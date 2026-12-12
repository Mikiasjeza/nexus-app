import type { Metadata } from 'next'
import Link from 'next/link'
import LegalPage, { List, Mail, Section, TableWrap } from '@/components/Legal/LegalPage'
import { LEGAL, SUBPROCESSORS } from '@/lib/legal'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'What Nexus collects, why, who it is shared with, and how to export or delete it.',
}

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      current="/privacy"
      summary={
        <>
          <p className="mb-2 font-medium text-ink">The short version</p>
          <List>
            <li>
              We collect only what we need to run your skill passport: your account, the skills and
              evidence you add, and billing status if you upgrade.
            </li>
            <li>
              We don&apos;t sell your data, show ads, or run advertising trackers. Anonymous usage
              stats (no cookies) run only if you allow them.
            </li>
            <li>
              Your profile is private until you turn on public sharing, and employers can only find
              you if you separately opt in.
            </li>
            <li>You can download or permanently delete your data at any time from Settings.</li>
          </List>
        </>
      }
    >
      <Section title="1. Who we are">
        <p>
          {LEGAL.LEGAL_ENTITY} (“Nexus”, “we”, “us”) operates this service and is the controller of
          your personal data.
          {LEGAL.POSTAL_ADDRESS ? ` Our address is ${LEGAL.POSTAL_ADDRESS}.` : ''} Questions or
          requests: <Mail to={LEGAL.contact.privacy} />.
        </p>
      </Section>

      <Section title="2. What we collect">
        <p className="font-medium text-ink">Information you give us</p>
        <List>
          <li>
            <strong className="text-ink">Account:</strong> name, email address and password.
            Passwords are stored only as a one-way bcrypt hash.
          </li>
          <li>
            <strong className="text-ink">Launch waitlist (optional):</strong> if you join the
            waitlist before Nexus opens, your email address, the consent wording you agreed to, when
            you agreed and confirmed, and the site that sent you (if the link said). We use it only
            to email you about the launch. Every email has an unsubscribe link.
          </li>
          <li>
            <strong className="text-ink">Optional profile details:</strong> bio, avatar and custom
            profile link, only if you add them.
          </li>
          <li>
            <strong className="text-ink">Skills and evidence:</strong> skill names, levels, notes,
            links, code snippets and files you choose to submit, plus a change history so you can
            see how a skill evolved.
          </li>
          <li>
            <strong className="text-ink">Skill assessments:</strong> the work you submit (code,
            queries or writing) and your answers to the follow-up questions. While an assessment is
            open we also record when you paste or copy text and when you leave the page, to help
            check that the work is your own.
          </li>
          <li>
            <strong className="text-ink">Assessment lockdown:</strong> Independent assessments run
            full screen. We record when you leave full screen or the window and for how long, pastes
            or drops from outside that were blocked, and whether a second screen was connected.
            Reviewers see these details; a credential only shows that it was taken under the
            lockdown.
          </li>
          <li>
            <strong className="text-ink">Camera snapshots (only if switched on):</strong> when an
            Independent assessment uses camera proctoring, and only after you agree, we take a small
            still photo about every 90 seconds and when you leave full screen. Only Nexus reviewers
            look at them, to check that the work is your own. We don&apos;t analyse your face or use
            the photos for anything else, and we delete them after 30 days.
          </li>
          <li>
            <strong className="text-ink">Career profile (optional):</strong> education (completed
            and in progress), work experience, certifications and licenses, career interests and
            goals, and job preferences such as location, work arrangement and salary range. It is
            private: we don&apos;t show it to employers or the public, and we don&apos;t mark any of
            it as verified just because you entered it. You can edit or delete it in Settings, and
            it is included when you download your data.
          </li>
          <li>
            <strong className="text-ink">Jobs (optional):</strong> jobs you save, applications you
            track (status, notes, next steps), feedback on job recommendations, and job alerts you
            set up (roles, locations, salary, frequency). Private to you. Job alert emails always
            include a one-click unsubscribe link.
          </li>
          <li>
            <strong className="text-ink">Resume import (optional):</strong> if you choose to fill
            your career profile from a resume, we read the file in memory and send its text to our
            AI provider to pull out your education, experience, certifications and skills. We
            don&apos;t store the file or its text. Nothing is added to your profile until you review
            and approve each item.
          </li>
          <li>
            <strong className="text-ink">AI career assistant:</strong> the messages you type into
            the chat.
          </li>
          <li>
            <strong className="text-ink">Messages:</strong> anything you send us by email or through
            the contact form. Contact-form messages are forwarded to our support inbox and not
            stored in our database.
          </li>
          <li>
            <strong className="text-ink">Employer accounts:</strong> if you sign up as an employer,
            your company name, website, logo and description, your role, the job listings you post
            and the talent pools you create.
          </li>
          <li>
            <strong className="text-ink">Waitlists:</strong> if you ask to hear when a plan opens,
            which plan, and a company name if you give one.
          </li>
        </List>
        <p className="font-medium text-ink">Information created when you use Nexus</p>
        <List>
          <li>
            <strong className="text-ink">AI verification results:</strong> the confidence score,
            explanation and suggestions returned for your evidence, plus token usage so we can
            enforce plan limits.
          </li>
          <li>
            <strong className="text-ink">Assessment results and credentials:</strong> your scores
            and, if you pass, a credential. Anyone with a credential&apos;s link can check it. It
            shows your name, the skill and level, your score, how the assessment was taken and its
            dates, and links to your profile if your profile is public.
          </li>
          <li>
            <strong className="text-ink">Activity log:</strong> in-product events such as “skill
            added” shown on your dashboard.
          </li>
          <li>
            <strong className="text-ink">Billing status:</strong> your plan, subscription status,
            billing dates and Stripe customer ID, and whether you have used a promotional price (so
            each offer is used only once). We never receive or store card numbers.
          </li>
          <li>
            <strong className="text-ink">Plan usage:</strong> how many formal assessments and
            practice rounds you use each month, so your plan&apos;s limits can be applied and shown
            to you.
          </li>
          <li>
            <strong className="text-ink">Sign-in session:</strong> a random session token stored in
            an HTTP-only cookie.
          </li>
        </List>
        <p className="font-medium text-ink">
          If you choose “Continue with Google”, Microsoft or LinkedIn
        </p>
        <List>
          <li>
            Your account ID with that provider, your name, your email address and whether the
            provider has verified that address. We use them to create your account or sign you in.
            We don&apos;t receive your password, contacts or files. We don&apos;t use or keep your
            profile picture, and we don&apos;t keep the provider&apos;s access token. You can remove
            Nexus&apos;s access at any time in that provider&apos;s account settings.
          </li>
        </List>
        <p className="font-medium text-ink">If you connect GitHub in Settings</p>
        <List>
          <li>
            Your GitHub user ID and username, so repositories you submit as evidence can be
            confirmed as yours. We ask only for read access to your public profile, don&apos;t keep
            the access token, and don&apos;t use GitHub to sign you in. You can remove Nexus&apos;s
            access at any time in your GitHub settings.
          </li>
        </List>
        <p className="font-medium text-ink">Technical data</p>
        <List>
          <li>
            Your IP address is used briefly in memory to rate-limit sign-in and other sensitive
            requests. We don&apos;t store it in our database. Our hosting provider keeps standard
            request logs for security and reliability.
          </li>
          <li>
            When an error occurs, our error monitor (Sentry) receives the error details, page
            address (with tokens and emails removed) and browser type. It does not receive your IP
            address, cookies or account details.
          </li>
          <li>
            Only if you allow “Diagnostics and usage stats” in cookie settings: a short replay of
            the moments before an error, with all text, form inputs and images hidden, and anonymous
            page views (page address without its query string, referrer, country, browser and device
            type) counted by Vercel Web Analytics without cookies.
          </li>
        </List>
        <p className="font-medium text-ink">What we deliberately don&apos;t collect</p>
        <List>
          <li>
            No advertising or cross-site tracking cookies, tracking pixels or device fingerprinting.
          </li>
          <li>No precise location, contacts, or data from other apps.</li>
          <li>
            No analytics or session recording unless you opt in to diagnostics and usage stats. Even
            then, page views are anonymous and cookie-free, and link query strings are dropped.
          </li>
        </List>
      </Section>

      <Section title="3. How we use it, and our legal basis">
        <TableWrap>
          <thead className="bg-raised text-ink">
            <tr>
              <th className="p-3 font-medium">Purpose</th>
              <th className="p-3 font-medium">Legal basis (GDPR)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr>
              <td className="p-3">Create and run your account and skill passport</td>
              <td className="p-3">Performance of our contract with you</td>
            </tr>
            <tr>
              <td className="p-3">
                Run AI verification, the career assistant and job matching when you use them
              </td>
              <td className="p-3">Performance of contract</td>
            </tr>
            <tr>
              <td className="p-3">Show your profile to employers, only if you opt in</td>
              <td className="p-3">Consent, which you can withdraw at any time in Settings</td>
            </tr>
            <tr>
              <td className="p-3">
                Detect and fix errors (error monitoring without personal data)
              </td>
              <td className="p-3">Legitimate interest in a working service</td>
            </tr>
            <tr>
              <td className="p-3">Process payments and keep billing records</td>
              <td className="p-3">Contract; legal obligation (tax and accounting)</td>
            </tr>
            <tr>
              <td className="p-3">Prevent abuse, secure accounts, rate limiting</td>
              <td className="p-3">Legitimate interest in keeping the service safe</td>
            </tr>
            <tr>
              <td className="p-3">Send service emails (e.g. password reset)</td>
              <td className="p-3">Performance of contract</td>
            </tr>
            <tr>
              <td className="p-3">Masked error replays and anonymous usage stats</td>
              <td className="p-3">Consent, which you can withdraw at any time</td>
            </tr>
          </tbody>
        </TableWrap>
        <p>We do not send marketing emails. If we ever offer them, they will be opt-in only.</p>
      </Section>

      <Section title="4. AI processing">
        <p>
          We use one AI provider at a time: currently Groq, otherwise Google Gemini, OpenAI or
          Anthropic. Depending on the feature you use, we send it:
        </p>
        <List>
          <li>
            <strong className="text-ink">Verification:</strong> the skill name, claimed level and
            the evidence content you submitted.
          </li>
          <li>
            <strong className="text-ink">Skill assessments:</strong> the task, the work you
            submitted and your answers to its questions, so it can score the parts that need
            judgement.
          </li>
          <li>
            <strong className="text-ink">Career assistant and job matching:</strong> your skill
            names, levels and verification status, the message you typed, and public job listings.
          </li>
        </List>
        <p>
          We never send your name or email. We only use API terms under which the provider may not
          train its models on our API data. If we send requests through our own self-hosted AI
          gateway, it only forwards them to the providers named here, on those same terms. Groq does
          not store request content by default, apart from logs it may keep for up to 30 days to fix
          errors or investigate abuse. We store only the results we show you (score, explanation,
          suggestions, matches) and token usage, not the provider&apos;s full raw response.
        </p>
        <p>
          AI results are informational and can be wrong. No legal or similarly significant decision
          is made about you solely by automated means. You can re-run a verification, edit your
          evidence, or ask us for a human review at <Mail to={LEGAL.contact.support} />.
        </p>
      </Section>

      <Section title="5. Who we share data with">
        <p>
          We don&apos;t sell or rent personal data, and we don&apos;t “share” it for cross-context
          behavioral advertising (as those terms are defined under California law). We share data
          only with the service providers below, who process it on our behalf. Apart from our error
          monitor (Sentry), we call them from our servers and none of them load scripts on Nexus
          pages. Sentry&apos;s browser reporting goes through our own domain. (Stripe&apos;s
          checkout and billing pages are hosted by Stripe under its own privacy policy.)
        </p>
        <TableWrap>
          <thead className="bg-raised text-ink">
            <tr>
              <th className="p-3 font-medium">Provider</th>
              <th className="p-3 font-medium">Purpose</th>
              <th className="p-3 font-medium">Data</th>
              <th className="p-3 font-medium">When</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {SUBPROCESSORS.map((p) => (
              <tr key={p.name}>
                <td className="p-3 text-ink">
                  {p.policyUrl ? (
                    <a
                      href={p.policyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-line-strong underline-offset-2 hover:text-ink"
                    >
                      {p.name}
                    </a>
                  ) : (
                    p.name
                  )}
                </td>
                <td className="p-3">{p.purpose}</td>
                <td className="p-3">{p.data}</td>
                <td className="p-3">{p.when}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
        <p>
          <strong className="text-ink">Public profile:</strong> if you turn on public sharing,
          anyone with your link can see your name, bio, avatar and the skills you marked public.
          Search engines may list your passport and verified-skill pages only if you also turn on
          “Show in search engines” in Settings; it is off by default. Your email is never shown.
          Turn sharing off in Settings at any time. We count views of your public profile so you can
          see them in Career+; we keep no IP address or visitor identity, only which company viewed
          it when the viewer is signed in to an employer account.
        </p>
        <p>
          <strong className="text-ink">Employers:</strong> employers on Nexus can search for
          candidates only if you turn on <em>both</em> your public profile and “Discoverable by
          employers” in Settings. They see the same information as your public profile (name, bio,
          avatar, public skills and verification status), never your email or private skills, and
          they can save you to a shortlist (“talent pool”). If you switch either setting off or
          delete your account, you disappear from search and from every shortlist straight away.
          Employers must use what they see only for recruiting, as required by our Terms.
        </p>
        <p>
          <strong className="text-ink">Messages:</strong> messages between you and a company are
          stored so both sides can read the conversation, and everyone on that company&apos;s team
          on Nexus can see its side. Companies can only start a conversation with you if you applied
          to one of their jobs or chose to be discoverable. Deleting your account deletes your
          conversations.
        </p>
        <p>
          <strong className="text-ink">When you apply to a job:</strong> the company you apply to,
          and its teammates on Nexus, receive your name, email address, any note you write and your
          passport, including your skills and their verification status. This is what lets them
          contact you. You can withdraw an application at any time; they keep what they already saw
          under their own responsibility for your data.
        </p>
        <p>
          We may also disclose data if required by law, or to protect the rights and safety of our
          users, and to a successor if Nexus is merged or acquired (we will notify you first).
        </p>
      </Section>

      <Section title="6. International transfers">
        <p>
          Our providers may process data in the United States and other countries. Where required,
          transfers rely on safeguards such as the EU Standard Contractual Clauses.
        </p>
      </Section>

      <Section title="7. How long we keep it">
        <List>
          <li>
            <strong className="text-ink">Account, skills, evidence, AI results, activity:</strong>{' '}
            until you delete them or your account.
          </li>
          <li>
            <strong className="text-ink">Assessments and credentials:</strong> until you delete your
            account. A credential stops being valid 24 months after it is issued.
          </li>
          <li>
            <strong className="text-ink">Plan usage, promotion records and waitlists:</strong> until
            you delete your account.
          </li>
          <li>
            <strong className="text-ink">Company, job listings and talent pools:</strong> until
            deleted, or until the last member of the company deletes their account.
          </li>
          <li>
            <strong className="text-ink">Assessment camera snapshots:</strong> 30 days, then deleted
            automatically.
          </li>
          <li>
            <strong className="text-ink">Launch waitlist:</strong> until you unsubscribe or ask us
            to delete it. After you unsubscribe we keep only the address, marked unsubscribed, so we
            never email you again.
          </li>
          <li>
            <strong className="text-ink">Error reports (Sentry):</strong> up to 90 days.
          </li>
          <li>
            <strong className="text-ink">Sign-in sessions:</strong> expire after 7 days.
          </li>
          <li>
            <strong className="text-ink">Password reset tokens:</strong> expire after use or within
            a short time.
          </li>
          <li>
            <strong className="text-ink">Billing records:</strong> kept by Stripe for as long as tax
            and accounting law requires.
          </li>
          <li>
            <strong className="text-ink">Backups:</strong> deleted data may remain in encrypted
            backups for up to 30 days before being overwritten.
          </li>
        </List>
      </Section>

      <Section title="8. Your rights and choices">
        <p>Wherever you live, you can:</p>
        <List>
          <li>
            <strong className="text-ink">Access and export:</strong> Settings → Privacy &amp; data →{' '}
            <em>Download my data</em> gives you a machine-readable copy.
          </li>
          <li>
            <strong className="text-ink">Correct:</strong> edit your profile and skills at any time.
          </li>
          <li>
            <strong className="text-ink">Delete:</strong> Settings → <em>Delete account</em>{' '}
            permanently removes your account and content. It takes effect immediately and cancels
            any active subscription.
          </li>
          <li>
            <strong className="text-ink">Withdraw consent:</strong> change cookie choices any time
            via{' '}
            <Link
              href="/cookies"
              className="underline decoration-line-strong underline-offset-2 hover:text-ink"
            >
              Cookie settings
            </Link>
            .
          </li>
          <li>
            <strong className="text-ink">Object or restrict</strong> processing based on legitimate
            interests.
          </li>
        </List>
        <p>
          For anything else, email <Mail to={LEGAL.contact.privacy} />. We respond within 30 days
          and won&apos;t treat you differently for using your rights. If you&apos;re in the EU/UK,
          you can also complain to your local data protection authority.
        </p>
      </Section>

      <Section title="9. Security">
        <p>
          We use TLS for all traffic, store passwords only as salted hashes, keep session cookies
          HTTP-only and limit access to production data. No system is perfectly secure; if a breach
          affects your data we will notify you as required by law.
        </p>
        <p>
          The people who run Nexus can see account records (your name, email address, plan,
          assessment results and credentials) to operate the service, review assessments and answer
          support requests. They cannot see your password.
        </p>
      </Section>

      <Section title="10. Children">
        <p>
          Nexus is not intended for anyone under 16, and we don&apos;t knowingly collect their data.
          If you believe a child has signed up, contact us and we&apos;ll delete the account.
        </p>
      </Section>

      <Section title="11. Changes to this policy">
        <p>
          If we make a material change, we&apos;ll email you and show a notice in the app at least
          14 days before it takes effect. The effective date at the top always reflects the current
          version.
        </p>
      </Section>
    </LegalPage>
  )
}
