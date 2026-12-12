/**
 * @jest-environment node
 */
import { GET as securityTxt } from '@/app/.well-known/security.txt/route'
import { getSupportInbox } from '@/lib/config/env'
import { LEGAL } from '@/lib/legal'

// The site shows the business address everywhere it lists a contact (contact,
// privacy, terms, cookies, AI, accessibility, copyright and security pages, and
// security.txt). It forwards to the owner's inbox, so nothing personal is published.
const BUSINESS_ADDRESS = 'founder@nexusverified.com'

describe('public contact address', () => {
  const savedContactEmail = process.env.CONTACT_EMAIL

  afterEach(() => {
    if (savedContactEmail === undefined) delete process.env.CONTACT_EMAIL
    else process.env.CONTACT_EMAIL = savedContactEmail
  })

  it.each(Object.entries(LEGAL.contact))('lists the business address for %s', (_role, address) => {
    expect(address).toBe(BUSINESS_ADDRESS)
  })

  it('publishes it in security.txt', async () => {
    const body = await securityTxt().text()
    expect(body).toContain(`Contact: mailto:${BUSINESS_ADDRESS}`)
    expect(body).not.toMatch(/gmail/i)
  })

  it('sends contact-form messages to it unless CONTACT_EMAIL names another inbox', () => {
    delete process.env.CONTACT_EMAIL
    expect(getSupportInbox()).toBe(BUSINESS_ADDRESS)

    process.env.CONTACT_EMAIL = 'inbox@example.com'
    expect(getSupportInbox()).toBe('inbox@example.com')
  })
})
