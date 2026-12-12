/**
 * Employers who need more than Business offers (feature plan decision 1, decided
 * 12 December 2026): the company plan panel links to the contact form, which
 * opens with the subject filled in.
 */

import React from 'react'
import { render, screen } from '@testing-library/react'
import ContactPage from '@/app/contact/page'
import PlanPanel from '@/components/Employer/PlanPanel'

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))
jest.mock('@/components/Layout/AppPageShell', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/components/UI/ToastProvider', () => ({
  useToast: () => ({ addToast: jest.fn() }),
}))
jest.mock('@/components/Security/Turnstile', () => ({
  __esModule: true,
  default: () => null,
  turnstileActive: false,
}))

const subjectOn = (path: string) => {
  window.history.pushState({}, '', path)
  render(<ContactPage />)
  return (screen.getByLabelText('Subject') as HTMLInputElement).value
}

beforeEach(() => {
  // The plan panel loads the company's plan; this test only needs its static text.
  global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) })
})

afterEach(() => window.history.pushState({}, '', '/'))

describe('asking for a bigger employer plan', () => {
  it('links from the plan panel to a contact form with the subject filled in', async () => {
    render(<PlanPanel />)
    const link = screen.getByRole('link', { name: 'Tell us what you need' })
    const href = link.getAttribute('href') as string
    expect(href).toBe('/contact?topic=bigger-plan')
    expect(subjectOn(href)).toBe('A bigger plan for our company')
    // Let the panel's plan request settle inside the test.
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your plan')
  })

  it.each(['/contact', '/contact?topic=careers', '/contact?topic=__proto__'])(
    'leaves the subject empty on %s',
    (path) => {
      expect(subjectOn(path)).toBe('')
    }
  )
})
