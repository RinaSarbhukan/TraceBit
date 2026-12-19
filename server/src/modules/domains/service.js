import dns from 'node:dns/promises'
import { safeFetch } from '../../utils/ssrf.js'

export function serializeDomain(dom) {
  return {
    id: dom.id,
    domain: dom.domain,
    status: dom.status,
    method: dom.method,
    verifiedAt: dom.verifiedAt,
    txtHost: `_tracebit.${dom.domain}`,
    txtValue: `tracebit-verify=${dom.token}`,
    wellKnownPath: '/.well-known/tracebit.txt'
  }
}

export async function verifyDomainOwnership(dom, { resolveTxtFn = dns.resolveTxt, fetchFn = safeFetch } = {}) {
  const expected = `tracebit-verify=${dom.token}`

  // 1. Check DNS TXT record at _tracebit.<domain>
  try {
    const records = await resolveTxtFn(`_tracebit.${dom.domain}`)
    const flat = (records || []).map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)))
    if (flat.some((txt) => txt.includes(expected) || txt.includes(dom.token))) {
      return { verified: true, method: 'dns' }
    }
  } catch {
    // Continue to file check
  }

  // 2. Check /.well-known/tracebit.txt over HTTPS (then HTTP) via SSRF-guarded client
  for (const scheme of ['https', 'http']) {
    try {
      const res = await fetchFn(`${scheme}://${dom.domain}/.well-known/tracebit.txt`, {
        method: 'GET',
        timeoutMs: 6000,
        maxBytes: 64 * 1024
      })
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const body = res.buffer.toString('utf8')
        if (body.includes(expected) || body.includes(dom.token)) {
          return { verified: true, method: 'file' }
        }
      }
    } catch {
      // Try next scheme
    }
  }

  return {
    verified: false,
    reason: `Token not found in TXT record (_tracebit.${dom.domain}) or /.well-known/tracebit.txt.`
  }
}
