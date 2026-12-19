import test from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { isBlockedIp, assertPublicUrl, safeFetch } from '../src/utils/ssrf.js'

test('isBlockedIp rejects private, loopback, link-local, multicast, and IPv4-mapped IPv6 addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.0.1.1',
    '0.0.0.0',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254'
  ]
  for (const ip of blocked) {
    assert.equal(isBlockedIp(ip), true, `Expected ${ip} to be blocked`)
  }
})

test('isBlockedIp allows public IPv4 and IPv6 unicast addresses', () => {
  const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111']
  for (const ip of allowed) {
    assert.equal(isBlockedIp(ip), false, `Expected ${ip} to be allowed`)
  }
})

test('assertPublicUrl blocks localhost, decimal/hex/short IPs, metadata IP, and non-http protocols', async () => {
  const fakePublicLookup = async () => [{ address: '93.184.216.34', family: 4 }]
  const targets = [
    'http://localhost:3000/test',
    'http://sub.localhost/test',
    'http://127.1/test',
    'http://2130706433/test',
    'http://0x7f000001/test',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/test',
    'http://[::ffff:127.0.0.1]/test',
    'file:///etc/passwd',
    'ftp://example.com/resource'
  ]
  for (const url of targets) {
    await assert.rejects(
      () => assertPublicUrl(url, fakePublicLookup),
      (err) => err.code === 'BLOCKED_TARGET',
      `Expected ${url} to throw BLOCKED_TARGET`
    )
  }
})

test('assertPublicUrl blocks hostnames that resolve to internal IPs via DNS', async () => {
  const internalLookup = async () => [{ address: '10.0.0.5', family: 4 }]
  await assert.rejects(
    () => assertPublicUrl('https://rebind.example.com/api', internalLookup),
    (err) => err.code === 'BLOCKED_TARGET'
  )
})

test('assertPublicUrl allows opt-in localhost:5000 only when DNS resolves to loopback', async () => {
  const localhostLookup = async () => [
    { address: '::1', family: 6 },
    { address: '127.0.0.1', family: 4 }
  ]
  const { address, family } = await assertPublicUrl(
    'http://localhost:5000/health',
    localhostLookup,
    { allowLocalhost: true }
  )
  assert.equal(address, '::1')
  assert.equal(family, 6)

  await assert.rejects(
    () => assertPublicUrl('http://localhost:5000/health', localhostLookup),
    (err) => err.code === 'BLOCKED_TARGET'
  )
  await assert.rejects(
    () => assertPublicUrl('http://localhost:5001/health', localhostLookup, { allowLocalhost: true }),
    (err) => err.code === 'BLOCKED_TARGET'
  )
  await assert.rejects(
    () => assertPublicUrl(
      'http://localhost:5000/health',
      async () => [{ address: '10.0.0.5', family: 4 }],
      { allowLocalhost: true }
    ),
    (err) => err.code === 'BLOCKED_TARGET'
  )
})

test('safeFetch blocks redirects to private targets and enforces 5-hop redirect limit', async () => {
  const lookupFn = async (host) => {
    if (host === 'internal.example.com') return [{ address: '127.0.0.1', family: 4 }]
    return [{ address: '93.184.216.34', family: 4 }]
  }

  const redirectToInternal = async () => ({
    statusCode: 302,
    headers: { location: 'http://internal.example.com/secret' },
    body: (async function* () {})()
  })

  await assert.rejects(
    () => safeFetch('https://public.example.com/start', { lookupFn, transport: redirectToInternal }),
    (err) => err.code === 'BLOCKED_TARGET'
  )

  let hops = 0
  const endlessRedirect = async () => {
    hops += 1
    return {
      statusCode: 302,
      headers: { location: `https://public.example.com/hop-${hops}` },
      body: (async function* () {})()
    }
  }

  await assert.rejects(
    () => safeFetch('https://public.example.com/hop-0', { lookupFn, transport: endlessRedirect }),
    (err) => err.code === 'BLOCKED_TARGET' && /Too many redirects/.test(err.message)
  )
})

test('safeFetch decompresses gzip response bodies', async () => {
  const lookupFn = async () => [{ address: '93.184.216.34', family: 4 }]
  const gz = zlib.gzipSync(Buffer.from('{"ok":true}'))
  const gzipTransport = async () => ({
    statusCode: 200,
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
    body: (async function* () {
      yield gz
    })()
  })

  const res = await safeFetch('https://public.example.com/gz', { lookupFn, transport: gzipTransport })
  assert.equal(res.buffer.toString('utf8'), '{"ok":true}')
})
