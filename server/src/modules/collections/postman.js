function parsePostmanUrl(urlObj) {
  if (!urlObj) return { url: '', params: [] }
  if (typeof urlObj === 'string') {
    try {
      const parsed = new URL(urlObj)
      const params = []
      for (const [key, value] of parsed.searchParams.entries()) {
        params.push({ key, value, enabled: true })
      }
      parsed.search = ''
      return { url: parsed.toString(), params }
    } catch {
      return { url: urlObj, params: [] }
    }
  }
  const raw = urlObj.raw || ''
  const [baseOnly] = raw.split('?')
  const params = Array.isArray(urlObj.query)
    ? urlObj.query.map((q) => ({ key: q.key || '', value: q.value || '', enabled: !q.disabled }))
    : []
  let url = baseOnly
  if (!url && Array.isArray(urlObj.host)) {
    const protocol = urlObj.protocol ? `${urlObj.protocol}://` : 'https://'
    const host = urlObj.host.join('.')
    const path = Array.isArray(urlObj.path) ? `/${urlObj.path.join('/')}` : ''
    url = `${protocol}${host}${path}`
  }
  return { url, params }
}

function parsePostmanAuth(auth) {
  if (!auth || !auth.type || auth.type === 'noauth') return { type: 'none' }
  const toMap = (arr) =>
    Object.fromEntries((Array.isArray(arr) ? arr : []).map((x) => [x.key, x.value ?? '']))

  if (auth.type === 'bearer') {
    const m = toMap(auth.bearer)
    return { type: 'bearer', token: m.token || '' }
  }
  if (auth.type === 'basic') {
    const m = toMap(auth.basic)
    return { type: 'basic', username: m.username || '', password: m.password || '' }
  }
  if (auth.type === 'apikey') {
    const m = toMap(auth.apikey)
    return {
      type: 'apikey',
      key: m.key || '',
      value: m.value || '',
      in: m.in === 'query' ? 'query' : 'header'
    }
  }
  return { type: 'none' }
}

function parsePostmanBody(body) {
  if (!body || !body.mode) return { type: 'none', content: '' }
  if (body.mode === 'raw') {
    const lang = body.options?.raw?.language
    const raw = body.raw || ''
    const isJson = lang === 'json' || raw.trim().startsWith('{') || raw.trim().startsWith('[')
    return { type: isJson ? 'json' : 'text', content: raw }
  }
  if (body.mode === 'urlencoded') {
    const sp = new URLSearchParams()
    for (const row of body.urlencoded || []) {
      if (!row.disabled && row.key) sp.append(row.key, row.value ?? '')
    }
    return { type: 'form', content: sp.toString() }
  }
  return { type: 'none', content: '' }
}

const VALID_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])

function flattenItems(items, prefix = '', out = []) {
  for (const entry of items || []) {
    if (Array.isArray(entry.item)) {
      const nextPrefix = prefix ? `${prefix} / ${entry.name || 'Folder'}` : (entry.name || '')
      flattenItems(entry.item, nextPrefix, out)
      continue
    }
    if (!entry.request) continue
    const req = entry.request
    const method = String(req.method || 'GET').toUpperCase()
    const { url, params } = parsePostmanUrl(req.url)
    const headers = Array.isArray(req.header)
      ? req.header.map((h) => ({ key: h.key || '', value: h.value || '', enabled: !h.disabled }))
      : []

    out.push({
      name: prefix ? `${prefix}: ${entry.name || url || 'Request'}` : (entry.name || url || 'Request'),
      method: VALID_METHODS.has(method) ? method : 'GET',
      url: url || 'https://example.com',
      headers,
      params,
      body: parsePostmanBody(req.body),
      auth: parsePostmanAuth(req.auth),
      assertions: []
    })
  }
  return out
}

export function parsePostmanCollection(payload) {
  const name = payload?.info?.name || payload?.name || 'Imported collection'
  const requests = flattenItems(payload?.item || [])
  return { name: String(name).slice(0, 100), requests }
}

export function exportPostmanCollection(collection) {
  return {
    info: {
      name: collection.name,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
    },
    item: (collection.requests || []).map((req) => {
      const query = (req.params || []).map((p) => ({
        key: p.key,
        value: p.value,
        disabled: p.enabled === false
      }))
      const header = (req.headers || []).map((h) => ({
        key: h.key,
        value: h.value,
        disabled: h.enabled === false
      }))

      let body
      if (req.body?.type === 'json' || req.body?.type === 'text') {
        body = {
          mode: 'raw',
          raw: req.body.content || '',
          options: { raw: { language: req.body.type === 'json' ? 'json' : 'text' } }
        }
      } else if (req.body?.type === 'form') {
        const sp = new URLSearchParams(req.body.content || '')
        body = {
          mode: 'urlencoded',
          urlencoded: Array.from(sp.entries()).map(([key, value]) => ({ key, value }))
        }
      }

      let auth
      if (req.auth?.type === 'bearer') {
        auth = { type: 'bearer', bearer: [{ key: 'token', value: req.auth.token || '', type: 'string' }] }
      } else if (req.auth?.type === 'basic') {
        auth = {
          type: 'basic',
          basic: [
            { key: 'username', value: req.auth.username || '', type: 'string' },
            { key: 'password', value: req.auth.password || '', type: 'string' }
          ]
        }
      } else if (req.auth?.type === 'apikey') {
        auth = {
          type: 'apikey',
          apikey: [
            { key: 'key', value: req.auth.key || '', type: 'string' },
            { key: 'value', value: req.auth.value || '', type: 'string' },
            { key: 'in', value: req.auth.in || 'header', type: 'string' }
          ]
        }
      }

      return {
        name: req.name || req.url,
        request: {
          method: req.method,
          header,
          ...(body ? { body } : {}),
          ...(auth ? { auth } : {}),
          url: {
            raw: req.url,
            ...(query.length ? { query } : {})
          }
        }
      }
    })
  }
}
