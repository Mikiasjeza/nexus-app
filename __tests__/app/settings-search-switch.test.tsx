/**
 * The "Show in search engines" switch in Settings → Visibility (feature plan
 * decision 4): it shows the saved choice and saves a change with the profile.
 */

import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import SettingsPage from '@/app/settings/page'

jest.mock('@/lib/api', () => ({
  authApi: { getCurrentUser: jest.fn(), updateProfile: jest.fn() },
}))
jest.mock('@/components/UI/ToastProvider', () => ({
  useToast: () => ({ addToast: jest.fn() }),
}))
jest.mock('@/components/Layout/AppPageShell', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}))
// Panels with their own data and providers; this test is about the Visibility switches.
jest.mock('@/components/Billing/BillingPanel', () => () => null)
jest.mock('@/components/Auth/ConnectedAccounts', () => () => null)
jest.mock('@/components/Auth/TwoFactorSettings', () => () => null)
jest.mock('@/components/Settings/EmployerSharing', () => () => null)
jest.mock('@/components/Settings/EmailSettings', () => () => null)
jest.mock('@/components/UI/CookiePreferencesButton', () => () => null)

const { authApi } = jest.requireMock('@/lib/api') as {
  authApi: { getCurrentUser: jest.Mock; updateProfile: jest.Mock }
}

const user = {
  id: 'me',
  email: 'me@example.com',
  name: 'Sample Person',
  publicProfile: true,
  shareableId: 'share123',
  discoverableByEmployers: false,
  openToWork: false,
  allowSearchIndexing: true,
  createdAt: '2026-12-01T00:00:00.000Z',
}

it('shows the saved choice and saves a change', async () => {
  authApi.getCurrentUser.mockResolvedValue(user)
  authApi.updateProfile.mockImplementation(async (data) => ({ ...user, ...data }))
  render(<SettingsPage />)

  const toggle = await screen.findByRole('switch', { name: 'Show in search engines' })
  expect(toggle).toBeChecked()

  fireEvent.click(toggle)
  expect(toggle).not.toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))

  await waitFor(() =>
    expect(authApi.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ allowSearchIndexing: false, publicProfile: true })
    )
  )
})
