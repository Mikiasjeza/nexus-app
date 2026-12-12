/**
 * @jest-environment node
 */

import { personPageRobots, personPagesListable } from '@/lib/search-indexing'

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

describe('search engines and people’s pages (decision 4)', () => {
  it('lists a page only when its owner opted in and Nexus is open', () => {
    delete process.env.PRELAUNCH_MODE
    expect(personPagesListable(true)).toBe(true)
    expect(personPageRobots(true)).toEqual({ index: true, follow: true })
    expect(personPagesListable(false)).toBe(false)
    expect(personPageRobots(false)).toEqual({ index: false, follow: false })
  })

  it('lists nothing while pre-launch mode is on, even for people who opted in', () => {
    process.env.PRELAUNCH_MODE = 'true'
    expect(personPagesListable(true)).toBe(false)
    expect(personPageRobots(true)).toEqual({ index: false, follow: false })
  })
})
