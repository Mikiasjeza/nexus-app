/**
 * @jest-environment node
 */

import {
  fetchPublicPage,
  isBlockedAddress,
  makeSafeLookup,
  parseFetchableUrl,
} from '@/lib/integrations/safe-fetch'

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true)
  })

  it.each(['93.184.216.34', '151.101.1.140', '2606:4700::6810:85e5', '::ffff:93.184.216.34'])(
    'allows public address %s',
    (address) => {
      expect(isBlockedAddress(address)).toBe(false)
    }
  )
})

describe('parseFetchableUrl', () => {
  it('accepts plain https links and resolves relative redirects', () => {
    expect(parseFetchableUrl('https://dribbble.com/jane')?.href).toBe('https://dribbble.com/jane')
    expect(parseFetchableUrl('/next', 'https://a.example.com/x')?.href).toBe(
      'https://a.example.com/next'
    )
  })

  it.each([
    'http://example.com/',
    'ftp://example.com/',
    'file:///etc/passwd',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://localhost/',
    'https://intranet/',
    'https://printer.local/',
    'https://u:p@example.com/',
    'https://example.com:22/',
  ])('refuses %s', (url) => {
    expect(parseFetchableUrl(url)).toBeNull()
  })
})

describe('makeSafeLookup', () => {
  const run = (addresses: { address: string; family: number }[], all = false) =>
    new Promise<{ err: NodeJS.ErrnoException | null; address: unknown }>((resolve) =>
      makeSafeLookup(async () => addresses)('host.example', { all }, (err, address) =>
        resolve({ err, address })
      )
    )

  it('refuses a name that resolves to a private address (DNS rebinding)', async () => {
    const { err } = await run([{ address: '10.0.0.5', family: 4 }])
    expect(err?.code).toBe('EBLOCKED')
  })

  it('refuses when any of several addresses is private', async () => {
    const { err } = await run([
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ])
    expect(err?.code).toBe('EBLOCKED')
  })

  it('passes public addresses through, singly or all at once', async () => {
    expect((await run([{ address: '93.184.216.34', family: 4 }])).address).toBe('93.184.216.34')
    expect((await run([{ address: '93.184.216.34', family: 4 }], true)).address).toEqual([
      { address: '93.184.216.34', family: 4 },
    ])
  })
})

describe('fetchPublicPage', () => {
  const ok = { status: 200, contentType: 'text/html', body: '<p>hi</p>', truncated: false }

  it('follows safe redirects and stops at unsafe ones', async () => {
    const request = jest
      .fn()
      .mockResolvedValueOnce({ ...ok, status: 301, location: '/moved', body: '' })
      .mockResolvedValueOnce(ok)
    const result = await fetchPublicPage('https://a.example.com/', { request })
    expect(result?.url).toBe('https://a.example.com/moved')

    const unsafe = jest
      .fn()
      .mockResolvedValueOnce({ ...ok, status: 302, location: 'https://169.254.169.254/', body: '' })
    expect(await fetchPublicPage('https://a.example.com/', { request: unsafe })).toBeNull()
    expect(unsafe).toHaveBeenCalledTimes(1)
  })

  it('gives up after three redirects', async () => {
    const request = jest
      .fn()
      .mockResolvedValue({ ...ok, status: 302, location: 'https://a.example.com/loop', body: '' })
    expect(await fetchPublicPage('https://a.example.com/', { request })).toBeNull()
    expect(request).toHaveBeenCalledTimes(4)
  })

  it('never requests a refused URL and returns null on errors or bad statuses', async () => {
    const request = jest.fn()
    expect(await fetchPublicPage('https://localhost/', { request })).toBeNull()
    expect(request).not.toHaveBeenCalled()
    expect(
      await fetchPublicPage('https://a.example.com/', {
        request: jest.fn().mockRejectedValue(new Error('boom')),
      })
    ).toBeNull()
    expect(
      await fetchPublicPage('https://a.example.com/', {
        request: jest.fn().mockResolvedValue({ ...ok, status: 404 }),
      })
    ).toBeNull()
  })
})
