import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Employee invite',
  robots: { index: false, follow: false },
}

export default function EmployeeInviteLayout({ children }: { children: React.ReactNode }) {
  return children
}
