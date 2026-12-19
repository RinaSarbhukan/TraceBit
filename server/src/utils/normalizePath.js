const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const OBJECT_ID_RE = /^[0-9a-f]{24}$/i
const NUMERIC_RE = /^\d+$/

export function normalizePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '/'
  const [pathname] = rawPath.split('?')
  const cleaned = pathname.startsWith('/') ? pathname : `/${pathname}`
  const segments = cleaned
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      if (seg.startsWith(':') || (seg.startsWith('{') && seg.endsWith('}'))) {
        return `:${seg.replace(/^[:{]|}$/g, '')}`
      }
      if (NUMERIC_RE.test(seg) || UUID_RE.test(seg) || OBJECT_ID_RE.test(seg)) {
        return ':id'
      }
      return seg
    })
  return `/${segments.join('/')}`
}

export function dedupeEndpoints(endpoints) {
  const seen = new Map()
  const rank = { openapi: 3, html: 2, js: 1, ai: 0 }
  for (const ep of endpoints) {
    const method = (ep.method || 'GET').toUpperCase()
    const path = normalizePath(ep.path)
    const key = `${method} ${path}`
    const existing = seen.get(key)
    if (!existing || (rank[ep.source] ?? 0) > (rank[existing.source] ?? 0)) {
      seen.set(key, { ...ep, method, path })
    }
  }
  return Array.from(seen.values())
}
