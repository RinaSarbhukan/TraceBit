import dns from 'node:dns/promises'
import net from 'node:net'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import { request as undiciRequest, Agent } from 'undici'

const gunzipAsync = promisify(zlib.gunzip)
const inflateAsync = promisify(zlib.inflate)
const brotliDecompressAsync = promisify(zlib.brotliDecompress)

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5
const DEFAULT_TIMEOUT_MS = 15000
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
}

function inCidr4(ipInt, baseStr, prefixLen) {
  const base = ipv4ToInt(baseStr)
  if (base === null) return false
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0
  return (ipInt & mask) === (base & mask)
}

function isBlockedIpv4(ip) {
  const n = ipv4ToInt(ip)
  if (n === null) return true
  return (
    inCidr4(n, '0.0.0.0', 8) ||        // "This" network
    inCidr4(n, '10.0.0.0', 8) ||       // Private RFC 1918
    inCidr4(n, '100.64.0.0', 10) ||    // Shared CGNAT RFC 6598
    inCidr4(n, '127.0.0.0', 8) ||      // Loopback
    inCidr4(n, '169.254.0.0', 16) ||   // Link-local & cloud metadata
    inCidr4(n, '172.16.0.0', 12) ||    // Private RFC 1918
    inCidr4(n, '192.0.0.0', 24) ||     // IETF protocol assignments
    inCidr4(n, '192.0.2.0', 24) ||     // TEST-NET-1
    inCidr4(n, '192.88.99.0', 24) ||   // 6to4 relay anycast
    inCidr4(n, '192.168.0.0', 16) ||   // Private RFC 1918
    inCidr4(n, '198.18.0.0', 15) ||    // Benchmarking
    inCidr4(n, '198.51.100.0', 24) ||  // TEST-NET-2
    inCidr4(n, '203.0.113.0', 24) ||   // TEST-NET-3
    inCidr4(n, '224.0.0.0', 4) ||      // Multicast
    inCidr4(n, '240.0.0.0', 4)         // Reserved / broadcast
  )
}

function expandIpv6(ip) {
  const clean = ip.toLowerCase().split('%')[0]
  if (clean.includes('.')) {
    const lastColon = clean.lastIndexOf(':')
    const v4Part = clean.slice(lastColon + 1)
    const v4Int = ipv4ToInt(v4Part)
    if (v4Int === null) return null
    const hi = ((v4Int >>> 16) & 0xffff).toString(16)
    const lo = (v4Int & 0xffff).toString(16)
    return expandIpv6(`${clean.slice(0, lastColon + 1)}${hi}:${lo}`)
  }
  const halves = clean.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - (left.length + right.length)
  if (halves.length === 1 && left.length !== 8) return null
  if (halves.length === 2 && missing < 0) return null
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right]
  if (groups.length !== 8) return null
  const nums = groups.map((g) => parseInt(g, 16))
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null
  return nums
}

export function isBlockedIp(address) {
  if (!address || typeof address !== 'string') return true
  const trimmed = address.trim().replace(/^\[|\]$/g, '')
  const ipVersion = net.isIP(trimmed)
  if (ipVersion === 4) return isBlockedIpv4(trimmed)
  if (ipVersion === 6) {
    const groups = expandIpv6(trimmed)
    if (!groups) return true
    const allZero = groups.every((g) => g === 0)
    if (allZero) return true // ::
    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1
    if (isLoopback) return true // ::1
    // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
    const isV4Mapped = groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0)
    if (isV4Mapped) {
      const v4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`
      return isBlockedIpv4(v4)
    }
    if ((groups[0] & 0xfe00) === 0xfc00) return true // fc00::/7 Unique local
    if ((groups[0] & 0xffc0) === 0xfe80) return true // fe80::/10 Link-local
    if ((groups[0] & 0xff00) === 0xff00) return true // ff00::/8 Multicast
    if (groups[0] === 0x0064 && groups[1] === 0xff9b) return true // 64:ff9b::/96 NAT64
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true // 100::/64 discard
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true // 2001:db8::/32 documentation
    return false
  }
  return true
}

function isBlockedHostname(hostname) {
  const lower = hostname.toLowerCase().replace(/\.$/, '')
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  )
}

function isLoopbackIp(address) {
  const trimmed = address.trim().replace(/^\[|\]$/g, '')
  const version = net.isIP(trimmed)
  if (version === 4) return inCidr4(ipv4ToInt(trimmed), '127.0.0.0', 8)
  if (version !== 6) return false

  const groups = expandIpv6(trimmed)
  if (!groups) return false
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true

  const isV4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff
  if (!isV4Mapped) return false
  const ipv4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`
  return inCidr4(ipv4ToInt(ipv4), '127.0.0.0', 8)
}

export async function assertPublicUrl(rawUrl, lookupFn = dns.lookup, { allowLocalhost = false } = {}) {
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    const err = new Error('URL is invalid.')
    err.code = 'VALIDATION_ERROR'
    throw err
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    const err = new Error('Only http and https protocols are allowed.')
    err.code = 'BLOCKED_TARGET'
    throw err
  }

  const host = url.hostname.replace(/^\[|\]$/g, '')
  const normalizedHost = host.toLowerCase().replace(/\.$/, '')
  if (allowLocalhost && normalizedHost === 'localhost' && url.port === '5000') {
    let records
    try {
      records = await lookupFn(host, { all: true, verbatim: true })
    } catch {
      const err = new Error('Could not resolve target hostname.')
      err.code = 'UPSTREAM_ERROR'
      throw err
    }

    if (!records?.length || records.some(({ address }) => !isLoopbackIp(address))) {
      const err = new Error('Local endpoint must resolve only to loopback addresses.')
      err.code = 'BLOCKED_TARGET'
      throw err
    }

    return { url, address: records[0].address, family: records[0].family || net.isIP(records[0].address) || 4 }
  }

  if (!host || isBlockedHostname(host)) {
    const err = new Error('Private and internal targets are not allowed.')
    err.code = 'BLOCKED_TARGET'
    throw err
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      const err = new Error('Target resolves to a private or reserved address.')
      err.code = 'BLOCKED_TARGET'
      throw err
    }
    return { url, address: host, family: net.isIP(host) }
  }

  let records
  try {
    records = await lookupFn(host, { all: true, verbatim: true })
  } catch {
    const err = new Error('Could not resolve target hostname.')
    err.code = 'UPSTREAM_ERROR'
    throw err
  }

  if (!records || !records.length) {
    const err = new Error('Could not resolve target hostname.')
    err.code = 'UPSTREAM_ERROR'
    throw err
  }

  if (records.some(({ address }) => isBlockedIp(address))) {
    const err = new Error('Target resolves to a private or reserved address.')
    err.code = 'BLOCKED_TARGET'
    throw err
  }

  return {
    url,
    address: records[0].address,
    family: records[0].family || net.isIP(records[0].address) || 4
  }
}

function createPinnedDispatcher(pinnedAddress, pinnedFamily) {
  return new Agent({
    connect: {
      lookup: (_hostname, opts, cb) => {
        if (typeof opts === 'function') {
          return opts(null, pinnedAddress, pinnedFamily)
        }
        if (opts && opts.all) {
          return cb(null, [{ address: pinnedAddress, family: pinnedFamily }])
        }
        return cb(null, pinnedAddress, pinnedFamily)
      }
    }
  })
}

export async function safeFetch(rawUrl, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    followRedirects = true,
    maxRedirects = MAX_REDIRECTS,
    lookupFn = dns.lookup,
    allowLocalhost = false,
    transport = undiciRequest
  } = options

  const effectiveMaxRedirects = followRedirects ? Math.min(MAX_REDIRECTS, Math.max(0, Number(maxRedirects) || 0)) : 0

  let currentUrl = rawUrl
  let currentMethod = method.toUpperCase()
  let currentBody = body
  let currentHeaders = { ...headers }

  const deadline = Date.now() + timeoutMs

  for (let hop = 0; hop <= effectiveMaxRedirects; hop++) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      const err = new Error('Target request timed out.')
      err.code = 'UPSTREAM_TIMEOUT'
      throw err
    }

    const { url, address, family } = await assertPublicUrl(currentUrl, lookupFn, { allowLocalhost })
    const dispatcher = transport === undiciRequest ? createPinnedDispatcher(address, family) : undefined

    let upstream
    try {
      const reqOptions = {
        method: currentMethod,
        headers: currentHeaders,
        headersTimeout: remaining,
        bodyTimeout: remaining,
        maxRedirections: 0
      }
      if (dispatcher) reqOptions.dispatcher = dispatcher
      if (currentBody !== undefined && !['GET', 'HEAD'].includes(currentMethod)) {
        reqOptions.body = currentBody
      }
      upstream = await transport(url.toString(), reqOptions)
    } catch (err) {
      if (dispatcher) await dispatcher.close().catch(() => {})
      const isTimeout =
        err?.code === 'UND_ERR_HEADERS_TIMEOUT' ||
        err?.code === 'UND_ERR_BODY_TIMEOUT' ||
        err?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        err?.name === 'AbortError' ||
        /timeout/i.test(err?.message || '')
      const wrapped = new Error(isTimeout ? 'The target did not respond within the timeout.' : 'The target could not be reached.')
      wrapped.code = isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'
      throw wrapped
    }

    if (followRedirects && REDIRECT_STATUSES.has(upstream.statusCode) && upstream.headers?.location) {
      // Drain redirect body before closing dispatcher
      try {
        for await (const _chunk of upstream.body) { /* drain */ }
      } catch { /* ignore */ }
      if (dispatcher) await dispatcher.close().catch(() => {})

      if (hop === effectiveMaxRedirects) {
        const err = new Error('Too many redirects.')
        err.code = 'BLOCKED_TARGET'
        throw err
      }

      const locationHeader = Array.isArray(upstream.headers.location)
        ? upstream.headers.location[0]
        : upstream.headers.location
      const nextUrl = new URL(locationHeader, url.toString())

      // Strip sensitive headers on cross-origin redirect
      if (nextUrl.origin !== url.origin) {
        delete currentHeaders.authorization
        delete currentHeaders.Authorization
        delete currentHeaders.cookie
        delete currentHeaders.Cookie
      }

      if (upstream.statusCode === 303 || ((upstream.statusCode === 301 || upstream.statusCode === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET'
        currentBody = undefined
      }

      currentUrl = nextUrl.toString()
      continue
    }

    const chunks = []
    let sizeBytes = 0
    let truncated = false
    try {
      for await (const chunk of upstream.body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        if (sizeBytes + buf.length > maxBytes) {
          const allowed = maxBytes - sizeBytes
          if (allowed > 0) {
            chunks.push(buf.subarray(0, allowed))
            sizeBytes += allowed
          }
          truncated = true
          break
        }
        chunks.push(buf)
        sizeBytes += buf.length
      }
    } catch (err) {
      if (dispatcher) await dispatcher.close().catch(() => {})
      const isTimeout = err?.code === 'UND_ERR_BODY_TIMEOUT' || /timeout/i.test(err?.message || '')
      const wrapped = new Error(isTimeout ? 'The target response timed out.' : 'Failed while reading target response.')
      wrapped.code = isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'
      throw wrapped
    }

    if (dispatcher) await dispatcher.close().catch(() => {})

    let buffer = Buffer.concat(chunks)
    if (!truncated && buffer.length > 0) {
      const encodingHeader = Array.isArray(upstream.headers?.['content-encoding'])
        ? upstream.headers['content-encoding'][0]
        : upstream.headers?.['content-encoding']
      const encoding = String(encodingHeader || '').toLowerCase().trim()
      try {
        if (encoding === 'gzip') {
          buffer = await gunzipAsync(buffer, { maxOutputLength: maxBytes })
        } else if (encoding === 'deflate') {
          buffer = await inflateAsync(buffer, { maxOutputLength: maxBytes })
        } else if (encoding === 'br') {
          buffer = await brotliDecompressAsync(buffer, { maxOutputLength: maxBytes })
        }
        sizeBytes = buffer.length
      } catch {
        // Keep raw buffer if decompression fails or exceeds cap
      }
    }

    return {
      statusCode: upstream.statusCode,
      statusText: upstream.statusMessage || '',
      headers: upstream.headers || {},
      buffer,
      sizeBytes,
      truncated,
      resolvedUrl: url.toString()
    }
  }
}
