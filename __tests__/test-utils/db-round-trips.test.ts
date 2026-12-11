/**
 * @jest-environment node
 */

import { roundTrips, tripsFor } from '@/test-utils/db-round-trips'

describe('tripsFor', () => {
  it('counts one trip for a query that reads no relations', () => {
    expect(tripsFor('User', { select: { id: true, email: true } }, { id: 'u1' })).toBe(1)
  })

  it('adds a trip for each relation read, nested ones included', () => {
    const args = {
      select: {
        subscriptions: { select: { plan: true } },
        companyMembers: {
          select: { company: { select: { subscriptions: { select: { plan: true } } } } },
        },
      },
    }
    const row = {
      subscriptions: [],
      companyMembers: [{ company: { subscriptions: [{ plan: 'pro' }] } }],
    }
    // user, subscriptions, companyMembers, company, company.subscriptions
    expect(tripsFor('User', args, row)).toBe(5)
    // No memberships: Prisma never asks for their companies.
    expect(tripsFor('User', args, { ...row, companyMembers: [] })).toBe(3)
  })

  it('skips relations when nothing was found', () => {
    expect(tripsFor('CompanyMember', { select: { company: true } }, null)).toBe(1)
  })

  it('ignores _count, which Prisma reads in the same query', () => {
    expect(
      tripsFor('Company', { include: { _count: { select: { jobListings: true } } } }, {})
    ).toBe(1)
  })
})

describe('roundTrips', () => {
  it('overlaps queries started together and chains ones that wait', async () => {
    const db = roundTrips()
    const one = db.answers('user.findUnique', { id: 'u1' })
    const two = db.answers('session.findUnique', { userId: 'u1' })
    await Promise.all([one(), two()])
    expect(db.elapsed()).toBe(1)
    await one()
    expect(db.elapsed()).toBe(2)
    expect(db.log.map((q) => [q.query, q.start, q.end])).toEqual([
      ['user.findUnique', 0, 1],
      ['session.findUnique', 0, 1],
      ['user.findUnique', 1, 2],
    ])
  })

  it('makes a query with a relation take two trips', async () => {
    const db = roundTrips()
    const member = db.answers('companyMember.findFirst', { company: { name: 'Acme' } })
    await member({ select: { company: { select: { name: true } } } })
    expect(db.elapsed()).toBe(2)
  })

  it('fails a query after one trip', async () => {
    const db = roundTrips()
    await expect(db.fails('user.findUnique', new Error('db down'))()).rejects.toThrow('db down')
    expect(db.elapsed()).toBe(1)
  })
})
