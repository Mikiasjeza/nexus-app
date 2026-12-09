'use client'

import { useEffect, useState } from 'react'
import Button from '@/components/UI/Button'
import { useToast } from '@/components/UI/ToastProvider'

type Sharing = { id: string; name: string; joinedAt: string }

/**
 * Companies whose employee invite you accepted: they can see your verified
 * skills while your passport is public. Shows nothing when there are none.
 */
export default function EmployerSharing({ disabled = false }: { disabled?: boolean }) {
  const { addToast } = useToast()
  const [companies, setCompanies] = useState<Sharing[]>([])

  useEffect(() => {
    fetch('/api/employments', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { companies: [] }))
      .then((data) => setCompanies(data.companies ?? []))
      .catch(() => setCompanies([]))
  }, [])

  if (companies.length === 0) return null

  const stop = async (company: Sharing) => {
    try {
      const res = await fetch(`/api/employments?id=${encodeURIComponent(company.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) throw new Error('Could not stop sharing.')
      setCompanies((prev) => prev.filter((c) => c.id !== company.id))
      addToast({ type: 'success', title: `Stopped sharing with ${company.name}` })
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not update',
        message: err instanceof Error ? err.message : 'Please try again.',
      })
    }
  }

  return (
    <div className="mt-8">
      <p className="font-medium">Your employers</p>
      <p className="mt-1 text-sm leading-relaxed text-ink-muted">
        You accepted these companies&apos; invites. They see your verified skills while your
        passport is public and visible to employers.
      </p>
      <ul className="ruled-list mt-3 border-y border-line">
        {companies.map((company) => (
          <li key={company.id} className="flex items-center justify-between gap-6 py-4">
            <span>{company.name}</span>
            <Button variant="secondary" size="sm" disabled={disabled} onClick={() => stop(company)}>
              Stop sharing
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
