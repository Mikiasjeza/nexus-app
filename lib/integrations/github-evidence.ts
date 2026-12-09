/**
 * Turn a GitHub repository link into evidence the AI can actually assess:
 * languages, dependencies, README and, crucially, whether the submitter
 * contributed to it, with how many commits their account authored and how
 * recently. Without that last check anyone could link a famous
 * repository and claim its authors' skills.
 *
 * Reads public data only. Set GITHUB_TOKEN (a token with no scopes is enough)
 * to raise GitHub's rate limit from 60 to 5,000 requests an hour.
 */

import { Octokit } from 'octokit'

const REQUEST_TIMEOUT_MS = 8000
const README_CHARS = 4000
const MANIFEST_CHARS = 2500
const MANIFESTS = ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'Cargo.toml']

export type Authorship =
  | { kind: 'owner' }
  | { kind: 'contributor'; contributions: number }
  | { kind: 'not_contributor' }
  | { kind: 'unconfirmed' }

export function parseGitHubRepoUrl(url: string): { owner: string; repo: string } | null {
  try {
    const parsed = new URL(url)
    if (!['github.com', 'www.github.com'].includes(parsed.hostname)) return null
    const [owner, rawRepo] = parsed.pathname.split('/').filter(Boolean)
    const repo = rawRepo?.replace(/\.git$/, '')
    const segment = /^[A-Za-z0-9_.-]+$/
    if (!owner || !repo || !segment.test(owner) || !segment.test(repo)) return null
    return { owner, repo }
  } catch {
    return null
  }
}

/** Commits in the repository that GitHub attributes to the submitter's account. */
export type CommitHistory = {
  /** Commits found authored by the account (counted up to MAX_COMMITS_COUNTED). */
  authored: number
  /** True when there were more than we counted. */
  capped: boolean
  /** All commits in the repository's default branch history, from the contributors list. */
  total: number | null
  firstAt: string | null
  lastAt: string | null
}

export const MAX_COMMITS_COUNTED = 300

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * A platform fact about the submitter's own commits: how many, what share of
 * the repository and how recent. Contains only numbers and dates, never text
 * from the repository.
 */
export function describeCommitHistory(history: CommitHistory, now: Date = new Date()): string {
  if (history.authored === 0) {
    return 'Commit history: GitHub shows no commits in this repository authored by the submitter’s linked account.'
  }
  const count = history.capped ? `more than ${MAX_COMMITS_COUNTED}` : String(history.authored)
  const parts = [`Commit history: ${count} commits authored by the submitter’s linked account`]
  if (history.total && history.total > 0) {
    const share = Math.min(100, Math.round((history.authored / history.total) * 100))
    parts[0] += ` (about ${share}% of the ${history.total} commits GitHub counts for the repository)`
  }
  parts[0] += '.'
  if (history.lastAt) {
    const days = Math.max(
      0,
      Math.floor((now.getTime() - new Date(history.lastAt).getTime()) / DAY_MS)
    )
    parts.push(`Most recent: ${history.lastAt.slice(0, 10)} (${days} days ago).`)
  }
  if (history.firstAt && history.firstAt !== history.lastAt) {
    parts.push(`Earliest counted: ${history.firstAt.slice(0, 10)}.`)
  }
  return parts.join(' ')
}

export function describeAuthorship(authorship: Authorship): string {
  switch (authorship.kind) {
    case 'owner':
      return 'Authorship: confirmed. The submitter owns this repository.'
    case 'contributor':
      return `Authorship: confirmed. The submitter made ${authorship.contributions} commits to this repository.`
    case 'not_contributor':
      return 'Authorship: NOT the submitter. Their linked GitHub account is not among the contributors, so this is not evidence of their own work.'
    case 'unconfirmed':
      return 'Authorship: unconfirmed. The submitter has not linked a GitHub account, so there is no proof this is their work.'
  }
}

function client(): Octokit {
  return new Octokit({
    auth: process.env.GITHUB_TOKEN || undefined,
    request: { timeout: REQUEST_TIMEOUT_MS },
  })
}

async function fileText(
  octokit: Octokit,
  owner: string,
  repo: string,
  path: string
): Promise<string | null> {
  try {
    const { data } = await octokit.rest.repos.getContent({ owner, repo, path })
    if (Array.isArray(data) || data.type !== 'file' || !('content' in data)) return null
    return Buffer.from(data.content, 'base64').toString('utf8')
  } catch {
    return null
  }
}

async function listContributors(octokit: Octokit, owner: string, repo: string) {
  try {
    return await octokit.paginate(octokit.rest.repos.listContributors, {
      owner,
      repo,
      per_page: 100,
    })
  } catch {
    // Very large repositories can't list contributors.
    return null
  }
}

async function findAuthorship(
  octokit: Octokit,
  owner: string,
  repo: string,
  ownerId: number,
  submitterGithubId: string | null
): Promise<{ authorship: Authorship; totalCommits: number | null }> {
  if (!submitterGithubId) return { authorship: { kind: 'unconfirmed' }, totalCommits: null }
  const contributors = await listContributors(octokit, owner, repo)
  const totalCommits = contributors
    ? contributors.reduce((sum, c) => sum + (c.contributions ?? 0), 0)
    : null
  if (String(ownerId) === submitterGithubId) return { authorship: { kind: 'owner' }, totalCommits }
  // Without a contributors list, don't assume either way.
  if (!contributors) return { authorship: { kind: 'unconfirmed' }, totalCommits }
  const match = contributors.find((c) => String(c.id) === submitterGithubId)
  return {
    authorship: match
      ? { kind: 'contributor', contributions: match.contributions }
      : { kind: 'not_contributor' },
    totalCommits,
  }
}

/** The account's current login (logins can be renamed; the numeric id can't). */
async function currentLogin(octokit: Octokit, githubId: string): Promise<string | null> {
  if (!/^\d+$/.test(githubId)) return null
  try {
    const { data } = await octokit.request('GET /user/{account_id}', {
      account_id: Number(githubId),
    })
    return typeof data.login === 'string' ? data.login : null
  } catch {
    return null
  }
}

/**
 * Commits authored by the account, newest first, counted up to
 * MAX_COMMITS_COUNTED. Null when GitHub couldn't be asked.
 */
async function findCommitHistory(
  octokit: Octokit,
  owner: string,
  repo: string,
  githubId: string,
  totalCommits: number | null
): Promise<CommitHistory | null> {
  const login = await currentLogin(octokit, githubId)
  if (!login) return null
  try {
    const dates: string[] = []
    let capped = false
    for (let page = 1; page <= MAX_COMMITS_COUNTED / 100; page++) {
      const { data } = await octokit.rest.repos.listCommits({
        owner,
        repo,
        author: login,
        per_page: 100,
        page,
      })
      for (const commit of data) {
        // Only commits GitHub links to this exact account, not a look-alike name.
        if (!commit.author || String(commit.author.id) !== githubId) continue
        const date = commit.commit.author?.date ?? commit.commit.committer?.date
        if (date) dates.push(date)
      }
      if (data.length < 100) break
      if (page === MAX_COMMITS_COUNTED / 100) capped = true
    }
    const sorted = [...dates].sort()
    return {
      authored: dates.length,
      capped,
      total: totalCommits,
      firstAt: sorted[0] ?? null,
      lastAt: sorted[sorted.length - 1] ?? null,
    }
  } catch {
    return null
  }
}

export type RepositoryEvidence = {
  /** Platform-checked authorship. Never contains user-written text. */
  authorship: string
  /** Repository contents. README and manifests are written by the repo owner: untrusted. */
  details: string
}

/**
 * What the repository contains and whether the submitter wrote it, or null
 * if the URL isn't a GitHub repository. Never throws: an unreachable
 * repository is described as such.
 */
export async function describeGitHubRepository(
  url: string,
  submitterGithubId: string | null
): Promise<RepositoryEvidence | null> {
  const ref = parseGitHubRepoUrl(url)
  if (!ref) return null
  const { owner, repo } = ref
  const octokit = client()

  let repoData
  try {
    repoData = (await octokit.rest.repos.get({ owner, repo })).data
  } catch {
    return {
      authorship: 'Authorship: unknown. The repository was not found or is private.',
      details: `GitHub repository ${owner}/${repo} could not be read.`,
    }
  }

  const [languages, readme, { authorship, totalCommits }, ...manifests] = await Promise.all([
    octokit.rest.repos
      .listLanguages({ owner, repo })
      .then(({ data }) => data)
      .catch(() => ({}) as Record<string, number>),
    octokit.rest.repos
      .getReadme({ owner, repo, mediaType: { format: 'raw' } })
      .then(({ data }) => String(data))
      .catch(() => null),
    findAuthorship(octokit, owner, repo, repoData.owner.id, submitterGithubId),
    ...MANIFESTS.map((path) => fileText(octokit, owner, repo, path)),
  ])

  // Only for accounts that own or contributed: there is nothing to count otherwise.
  const history =
    submitterGithubId && (authorship.kind === 'owner' || authorship.kind === 'contributor')
      ? await findCommitHistory(octokit, owner, repo, submitterGithubId, totalCommits)
      : null

  const totalBytes = Object.values(languages).reduce((sum, bytes) => sum + bytes, 0)
  const languageSummary = Object.entries(languages)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)
    .map(([name, bytes]) => `${name} ${Math.round((bytes / totalBytes) * 100)}%`)
    .join(', ')

  const sections = [
    `GitHub repository ${repoData.full_name}`,
    repoData.fork ? 'This repository is a fork of another project.' : '',
    repoData.description ? `Description: ${repoData.description}` : '',
    languageSummary ? `Languages: ${languageSummary}` : '',
    `Stars: ${repoData.stargazers_count}. Created ${repoData.created_at.slice(0, 10)}, last pushed ${repoData.pushed_at?.slice(0, 10) ?? 'unknown'}.`,
    ...MANIFESTS.map((path, i) =>
      manifests[i] ? `${path}:\n${manifests[i]!.slice(0, MANIFEST_CHARS)}` : ''
    ),
    readme ? `README (start):\n${readme.slice(0, README_CHARS)}` : '',
  ]
  return {
    authorship: [describeAuthorship(authorship), history ? describeCommitHistory(history) : '']
      .filter(Boolean)
      .join(' '),
    details: sections.filter(Boolean).join('\n\n'),
  }
}
