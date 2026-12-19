import { safeFetch } from '../../utils/ssrf.js'
import { dedupeEndpoints, normalizePath } from '../../utils/normalizePath.js'

const OPENAPI_PATHS = [
  '/openapi.json',
  '/swagger.json',
  '/v3/api-docs',
  '/api-docs',
  '/api/openapi.json',
  '/api/swagger.json',
  '/api/v3/openapi.json',
  '/swagger/v1/swagger.json',
  '/swagger/v2/swagger.json',
  '/openapi/v1.json'
]
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
const MAX_PAGES = 12
const MAX_SCRIPTS = 40
const MAX_SCRIPT_BYTES = 2 * 1024 * 1024
const JOB_BUDGET_MS = 30000

const STATIC_EXT_RE = /\.(?:js|mjs|cjs|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|map|json)$/i

export function parseOpenApiSpec(spec, origin = '') {
  if (!spec || typeof spec !== 'object' || !spec.paths || typeof spec.paths !== 'object') {
    return []
  }
  let serverPrefix = ''
  const firstServer = spec.servers?.[0]?.url
  if (typeof firstServer === 'string' && firstServer.trim()) {
    try {
      const resolved = origin ? new URL(firstServer, origin) : new URL(firstServer)
      serverPrefix = resolved.pathname.replace(/\/$/, '')
    } catch {
      if (firstServer.startsWith('/')) serverPrefix = firstServer.replace(/\/$/, '')
    }
  }

  const endpoints = []
  for (const [rawPath, methodsObj] of Object.entries(spec.paths)) {
    if (!methodsObj || typeof methodsObj !== 'object') continue
    const combinedPath = serverPrefix && !rawPath.startsWith(serverPrefix) ? `${serverPrefix}${rawPath}` : rawPath
    for (const [methodKey, op] of Object.entries(methodsObj)) {
      const method = methodKey.toUpperCase()
      if (!HTTP_METHODS.has(method)) continue
      endpoints.push({
        method,
        path: normalizePath(combinedPath),
        rawPath: combinedPath,
        summary: op?.summary || op?.operationId || '',
        source: 'openapi',
        confidence: 'high',
        unverified: method !== 'GET'
      })
    }
  }
  return endpoints
}

function parseCandidateTarget(candidate) {
  if (!candidate || typeof candidate !== 'string') return null
  try {
    if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
      const u = new URL(candidate)
      if (STATIC_EXT_RE.test(u.pathname)) return null
      return { rawPath: u.pathname, fullUrl: `${u.origin}${u.pathname}` }
    }
    const clean = candidate.split('?')[0]
    if (STATIC_EXT_RE.test(clean)) return null
    return { rawPath: clean, fullUrl: null }
  } catch {
    return null
  }
}

function addCodeEndpoint(endpoints, candidate, method, source) {
  const target = parseCandidateTarget(candidate)
  if (!target) return
  const normalizedMethod = HTTP_METHODS.has(method) ? method : 'GET'
  endpoints.push({
    method: normalizedMethod,
    path: normalizePath(target.rawPath),
    rawPath: target.rawPath,
    fullUrl: target.fullUrl,
    source,
    confidence: 'medium',
    unverified: normalizedMethod !== 'GET'
  })
}

function normalizeTemplateTarget(candidate) {
  const normalized = candidate.replace(/\$\{[^}]*\}/g, ':id')
  return normalized.replace(/^:id(?=\/)/, '')
}

export function extractEndpointsFromCode(code, source = 'js') {
  if (!code || typeof code !== 'string') return []
  const endpoints = []

  // Match explicit fetch('...') / fetch("...") / fetch(`...`) calls
  const fetchRe = /fetch\(\s*['"`]((?:https?:\/\/[^'"`\s]+)?\/[^'"`\s]*)['"`](?:\s*,\s*\{[^}]*method\s*:\s*['"`]([A-Za-z]+)['"`])?/gi
  let m
  while ((m = fetchRe.exec(code)) !== null) {
    if (m[1].includes('${')) continue
    const target = parseCandidateTarget(m[1])
    const method = (m[2] || 'GET').toUpperCase()
    if (target) addCodeEndpoint(endpoints, m[1], method, source)
  }

  // Match axios.get/post/put/patch/delete(...)
  const axiosRe = /axios\.(get|post|put|patch|delete|head|options)\(\s*['"`]((?:https?:\/\/[^'"`\s]+)?\/[^'"`\s]*)['"`]/gi
  while ((m = axiosRe.exec(code)) !== null) {
    if (m[2].includes('${')) continue
    const method = m[1].toUpperCase()
    addCodeEndpoint(endpoints, m[2], method, source)
  }

  const clientRe = /\b[\w$]*(?:api|client|http|request)[\w$]*\.(get|post|put|patch|delete|head|options)\(\s*(['"`])((?:https?:\/\/[^'"`\s]+)?\/[^'"`\s]*)\2/gi
  while ((m = clientRe.exec(code)) !== null) {
    if (m[3].includes('${')) continue
    addCodeEndpoint(endpoints, m[3], m[1].toUpperCase(), source)
  }

  const templateFetchRe = /\bfetch\s*\(\s*`([^`]+)`/gi
  while ((m = templateFetchRe.exec(code)) !== null) {
    const tail = code.slice(templateFetchRe.lastIndex)
    const callEnd = tail.indexOf(')')
    const callOptions = callEnd < 0 ? tail : tail.slice(0, callEnd)
    const method = /\bmethod\s*:\s*['"`]([A-Za-z]+)['"`]/i.exec(callOptions)?.[1] || 'GET'
    addCodeEndpoint(endpoints, normalizeTemplateTarget(m[1]), method.toUpperCase(), source)
  }

  const templateClientRe = /\b[\w$]*(?:api|client|http|request)[\w$]*\.(get|post|put|patch|delete|head|options)\(\s*`([^`]+)`/gi
  while ((m = templateClientRe.exec(code)) !== null) {
    const candidate = normalizeTemplateTarget(m[2])
    addCodeEndpoint(endpoints, candidate, m[1].toUpperCase(), source)
  }

  const inferredEndpoints = []

  // Match template literals like `${BASE}/api/...` or `${url}/v1/...`
  const templateRe = /\$\{[^}]+\}(\/(?:api|v\d+|health|status|ping)(?:\/[a-zA-Z0-9._:${}-]+)*)/g
  while ((m = templateRe.exec(code)) !== null) {
    const rawPath = m[1].split('?')[0]
    if (STATIC_EXT_RE.test(rawPath)) continue
    inferredEndpoints.push({
      method: 'GET',
      path: normalizePath(rawPath),
      rawPath,
      fullUrl: null,
      source,
      confidence: 'medium',
      unverified: false
    })
  }

  // Match string literals containing /api/..., /v1/..., or explicit external /api/... URLs
  const pathRe = /['"`]((?:https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?)?\/(?:api|v\d+)(?:\/[a-zA-Z0-9._:${}-]+)+)['"`]/g
  while ((m = pathRe.exec(code)) !== null) {
    const target = parseCandidateTarget(m[1])
    if (!target) continue
    inferredEndpoints.push({
      method: 'GET',
      path: normalizePath(target.rawPath),
      rawPath: target.rawPath,
      fullUrl: target.fullUrl,
      source,
      confidence: 'medium',
      unverified: false
    })
  }

  const explicitPaths = new Set(endpoints.map((endpoint) => normalizePath(endpoint.path)))
  endpoints.push(...inferredEndpoints.filter((endpoint) => !explicitPaths.has(normalizePath(endpoint.path))))
  return endpoints
}

function extractScriptUrls(html, baseUrl) {
  const urls = []
  const baseOrigin = new URL(baseUrl).origin
  const scriptRe = /<script\b[^>]*src\s*=\s*['"]([^'"]+)['"][^>]*>/gi
  const preloadRe = /<link\b[^>]*rel\s*=\s*['"]modulepreload['"][^>]*href\s*=\s*['"]([^'"]+)['"][^>]*>/gi
  for (const re of [scriptRe, preloadRe]) {
    let m
    while ((m = re.exec(html)) !== null && urls.length < MAX_SCRIPTS) {
      try {
        const resolved = new URL(m[1], baseUrl)
        if (resolved.origin === baseOrigin && !urls.includes(resolved.toString())) {
          urls.push(resolved.toString())
        }
      } catch {
        // ignore invalid script URL
      }
    }
  }
  return urls
}

function extractPageUrls(html, baseUrl) {
  const urls = []
  const baseOrigin = new URL(baseUrl).origin
  const linkRe = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi
  let match
  while ((match = linkRe.exec(html)) !== null) {
    try {
      const url = new URL(match[1] || match[2] || match[3], baseUrl)
      if (url.origin !== baseOrigin || STATIC_EXT_RE.test(url.pathname)) continue
      url.search = ''
      url.hash = ''
      const resolved = url.toString()
      if (!urls.includes(resolved)) urls.push(resolved)
    } catch {
      // ignore invalid links
    }
  }
  return urls
}

function extractFormEndpoints(html, baseUrl) {
  const endpoints = []
  const baseOrigin = new URL(baseUrl).origin
  const formRe = /<form\b([^>]*)>/gi
  let match
  while ((match = formRe.exec(html)) !== null) {
    const actionMatch = /\baction\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[1])
    const methodMatch = /\bmethod\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[1])
    if (!actionMatch && !methodMatch) continue
    const action = actionMatch ? actionMatch[1] || actionMatch[2] || actionMatch[3] : baseUrl
    const method = (methodMatch ? methodMatch[1] || methodMatch[2] || methodMatch[3] : 'GET').toUpperCase()
    if (!HTTP_METHODS.has(method)) continue
    try {
      const target = new URL(action, baseUrl)
      if (target.origin !== baseOrigin) continue
      endpoints.push({
        method,
        path: normalizePath(target.pathname),
        rawPath: target.pathname,
        fullUrl: null,
        source: 'form',
        confidence: 'medium',
        unverified: method !== 'GET'
      })
    } catch {
      // ignore invalid form actions
    }
  }
  return endpoints
}

export async function runDetectJob({ job, store, userId, fetchFn = safeFetch }) {
  const deadline = Date.now() + JOB_BUDGET_MS
  const timeLeft = () => Math.max(1000, deadline - Date.now())

  try {
    const baseUrl = new URL(job.url)
    const origin = baseUrl.origin
    const found = []

    // Step 1: Probe common OpenAPI / Swagger endpoints (GET only)
    for (const probePath of OPENAPI_PATHS) {
      if (Date.now() >= deadline) break
      try {
        const probeUrl = new URL(probePath, origin).toString()
        const res = await fetchFn(probeUrl, { method: 'GET', timeoutMs: Math.min(1500, timeLeft()) })
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const text = res.buffer.toString('utf8')
          try {
            const json = JSON.parse(text)
            const parsed = parseOpenApiSpec(json, origin)
            found.push(...parsed)
          } catch {
            // not valid JSON
          }
        }
      } catch {
        // continue probing
      }
    }

    // Crawl a bounded number of same-origin pages and their scripts for client API calls.
    if (Date.now() < deadline) {
      const pageQueue = [new URL(job.url).toString()]
      const queuedPages = new Set(pageQueue)
      const visitedPages = new Set()
      const scannedScripts = new Set()

      while (pageQueue.length > 0 && visitedPages.size < MAX_PAGES && Date.now() < deadline) {
        const pageUrl = pageQueue.shift()
        visitedPages.add(pageUrl)
        let htmlRes
        if (Date.now() >= deadline) break
        try {
          htmlRes = await fetchFn(pageUrl, { method: 'GET', timeoutMs: Math.min(4000, timeLeft()) })
        } catch {
          continue
        }
        if (htmlRes.statusCode < 200 || htmlRes.statusCode >= 300) continue

        const contentType = htmlRes.headers?.['content-type']
        const normalizedContentType = Array.isArray(contentType) ? contentType[0] : contentType
        if (normalizedContentType && !String(normalizedContentType).toLowerCase().includes('text/html')) {
          continue
        }

        const html = htmlRes.buffer.toString('utf8')
        const page = new URL(pageUrl)
        if (!STATIC_EXT_RE.test(page.pathname)) {
          found.push({
            method: 'GET',
            path: normalizePath(page.pathname),
            rawPath: page.pathname,
            fullUrl: page.toString(),
            source: 'page',
            confidence: 'medium',
            unverified: false
          })
        }
        found.push(...extractEndpointsFromCode(html, 'html'))
        found.push(...extractFormEndpoints(html, pageUrl))

        for (const linkedPage of extractPageUrls(html, pageUrl)) {
          if (!queuedPages.has(linkedPage) && queuedPages.size < MAX_PAGES) {
            queuedPages.add(linkedPage)
            pageQueue.push(linkedPage)
          }
        }

        for (const scriptUrl of extractScriptUrls(html, pageUrl)) {
          if (scannedScripts.has(scriptUrl) || scannedScripts.size >= MAX_SCRIPTS) continue
          scannedScripts.add(scriptUrl)
          if (Date.now() >= deadline) break
          try {
            const jsRes = await fetchFn(scriptUrl, {
              method: 'GET',
              timeoutMs: Math.min(3000, timeLeft()),
              maxBytes: MAX_SCRIPT_BYTES
            })
            if (jsRes.statusCode >= 200 && jsRes.statusCode < 300) {
              found.push(...extractEndpointsFromCode(jsRes.buffer.toString('utf8'), 'js'))
            }
          } catch {
            // ignore individual script failures
          }
        }
      }
    }

    const deduped = dedupeEndpoints(found).map((ep) => {
      const targetPath = ep.rawPath && !ep.rawPath.includes('${') ? ep.rawPath : ep.path
      const resolvedFullUrl = ep.fullUrl || new URL(targetPath, origin).toString()
      return {
        ...ep,
        url: resolvedFullUrl
      }
    })

    const runnableGets = deduped.filter((ep) => ep.method === 'GET')

    let collectionId = null
    if (job.createCollection !== false && runnableGets.length > 0) {
      const requests = runnableGets.slice(0, 200).map((ep) => ({
        name: ep.summary || `GET ${ep.path}`,
        method: 'GET',
        url: ep.url,
        headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
        params: [],
        body: { type: 'none', content: '' },
        auth: { type: 'none' },
        assertions: [{ type: 'status_equals', value: 200 }]
      }))
      const col = await store.createCollection(userId, {
        name: `Detected: ${baseUrl.hostname}`,
        source: 'detected',
        requests
      })
      collectionId = col.id
    }

    await store.updateDetectJob(job.id, {
      status: 'ready',
      collectionId,
      endpoints: deduped.map(({ method, path, url, summary, source, confidence, unverified }) => ({
        method,
        path,
        url,
        summary: summary || '',
        source,
        confidence,
        unverified: Boolean(unverified)
      })),
      error: null
    })
  } catch (err) {
    await store.updateDetectJob(job.id, {
      status: 'failed',
      error: err?.message || 'Endpoint detection failed.'
    })
  }
}
