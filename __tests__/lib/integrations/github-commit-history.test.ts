/**
 * @jest-environment node
 */

import {
  describeCommitHistory,
  describeGitHubRepository,
  MAX_COMMITS_COUNTED,
} from '@/lib/integrations/github-evidence'

const api = {
  get: jest.fn(),
  listLanguages: jest.fn(),
  getReadme: jest.fn(),
  getContent: jest.fn(),
  listContributors: jest.fn(),
  listCommits: jest.fn(),
  request: jest.fn(),
}

jest.mock('octokit', () => ({
  Octokit: jest.fn().mockImplementation(() => ({
    rest: {
      repos: {
        get: api.get,
        listLanguages: api.listLanguages,
        getReadme: api.getReadme,
        getContent: api.getContent,
        listContributors: api.listContributors,
        listCommits: api.listCommits,
      },
    },
    paginate: (fn: (args: unknown) => Promise<{ data: unknown }>, args: unknown) =>
      fn(args).then((r) => r.data),
    request: api.request,
  })),
}))

const NOW = new Date('2026-12-09T00:00:00Z')

describe('describeCommitHistory', () => {
  it('gives the count, share and recency as numbers and dates only', () => {
    const text = describeCommitHistory(
      {
        authored: 40,
        capped: false,
        total: 160,
        firstAt: '2025-01-02T00:00:00Z',
        lastAt: '2026-12-01T00:00:00Z',
      },
      NOW
    )
    expect(text).toContain('40 commits authored by the submitter’s linked account')
    expect(text).toContain('about 25% of the 160 commits')
    expect(text).toContain('Most recent: 2026-12-01 (8 days ago)')
    expect(text).toContain('Earliest counted: 2025-01-02')
  })

  it('says so when the account authored nothing', () => {
    expect(
      describeCommitHistory({ authored: 0, capped: false, total: 10, firstAt: null, lastAt: null })
    ).toContain('no commits')
  })

  it('marks a capped count', () => {
    expect(
      describeCommitHistory({
        authored: MAX_COMMITS_COUNTED,
        capped: true,
        total: null,
        firstAt: null,
        lastAt: null,
      })
    ).toContain(`more than ${MAX_COMMITS_COUNTED}`)
  })
})

function commit(authorId: number, date: string) {
  return { author: { id: authorId }, commit: { author: { date } } }
}

describe('describeGitHubRepository commit history', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    api.get.mockResolvedValue({
      data: {
        full_name: 'someone/project',
        owner: { id: 1 },
        fork: false,
        description: null,
        stargazers_count: 3,
        created_at: '2024-01-01T00:00:00Z',
        pushed_at: '2026-12-01T00:00:00Z',
      },
    })
    api.listLanguages.mockResolvedValue({ data: { TypeScript: 100 } })
    api.getReadme.mockRejectedValue(new Error('none'))
    api.getContent.mockRejectedValue(new Error('none'))
    api.listContributors.mockResolvedValue({
      data: [
        { id: 1, contributions: 90 },
        { id: 42, contributions: 10 },
      ],
    })
    api.request.mockResolvedValue({ data: { login: 'current-login' } })
  })

  it('counts commits linked to the submitter’s account id, not look-alikes', async () => {
    api.listCommits.mockResolvedValue({
      data: [
        commit(42, '2026-11-30T00:00:00Z'),
        commit(42, '2026-06-01T00:00:00Z'),
        commit(7, '2026-10-01T00:00:00Z'),
        { author: null, commit: { author: { date: '2026-10-02T00:00:00Z' } } },
      ],
    })
    const result = await describeGitHubRepository('https://github.com/someone/project', '42')
    expect(api.request).toHaveBeenCalledWith('GET /user/{account_id}', { account_id: 42 })
    expect(api.listCommits).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'someone', repo: 'project', author: 'current-login' })
    )
    expect(result?.authorship).toContain('made 10 commits')
    expect(result?.authorship).toContain('2 commits authored')
    expect(result?.authorship).toContain('about 2% of the 100 commits')
    expect(result?.authorship).toContain('Most recent: 2026-11-30')
  })

  it('skips the commit lookup when the submitter is not a contributor', async () => {
    const result = await describeGitHubRepository('https://github.com/someone/project', '99')
    expect(api.listCommits).not.toHaveBeenCalled()
    expect(result?.authorship).toContain('NOT the submitter')
    expect(result?.authorship).not.toContain('Commit history')
  })

  it('still describes authorship when the commit lookup fails', async () => {
    api.listCommits.mockRejectedValue(new Error('rate limited'))
    const result = await describeGitHubRepository('https://github.com/someone/project', '1')
    expect(result?.authorship).toContain('owns this repository')
    expect(result?.authorship).not.toContain('Commit history')
  })
})
