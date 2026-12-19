import { Router } from 'express'
import { proxySendSchema } from './schema.js'
import { formatZodError } from '../../middleware/errorHandler.js'
import { decryptSecret, isEncrypted, MASK_VALUE } from '../../utils/crypto.js'
import { buildVariableMap, resolveRequestVariables } from '../../utils/variables.js'
import { safeFetch } from '../../utils/ssrf.js'
import { runAssertions } from '../../utils/assertions.js'

function hasHeader(headers, targetName) {
  const lower = targetName.toLowerCase()
  return Object.keys(headers).some((k) => k.toLowerCase() === lower)
}

function isTextContentType(contentType = '') {
  const ct = String(contentType).toLowerCase()
  return (
    ct.includes('text/') ||
    ct.includes('json') ||
    ct.includes('javascript') ||
    ct.includes('xml') ||
    ct.includes('x-www-form-urlencoded') ||
    ct.includes('graphql') ||
    ct === ''
  )
}

function buildUrlWithParams(rawUrl, params = []) {
  const target = new URL(rawUrl)
  for (const param of params) {
    if (param.enabled !== false && param.key) {
      target.searchParams.append(param.key, param.value ?? '')
    }
  }
  return target
}

function prepareBody(bodyConfig, headers) {
  if (!bodyConfig || bodyConfig.type === 'none') return undefined
  const content = bodyConfig.content ?? ''
  if (bodyConfig.type === 'json') {
    if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/json'
    return content
  }
  if (bodyConfig.type === 'form') {
    if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded'
    const trimmed = content.trim()
    if (trimmed.startsWith('{')) {
      try {
        const obj = JSON.parse(trimmed)
        const sp = new URLSearchParams()
        for (const [k, v] of Object.entries(obj)) sp.append(k, String(v ?? ''))
        return sp.toString()
      } catch {
        return content
      }
    }
    return content
  }
  if (bodyConfig.type === 'text' && !hasHeader(headers, 'content-type')) {
    headers['Content-Type'] = 'text/plain; charset=utf-8'
  }
  return content
}

export function createProxyRouter({ store, config, fetchFn = safeFetch }) {
  const router = Router()

  router.post('/send', async (req, res, next) => {
    const parsed = proxySendSchema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json(formatZodError(parsed.error))
    }

    const rawRequest = parsed.data.request
    const { environmentId, collectionId } = parsed.data

    // Unmask stored auth secrets in memory if sending a saved request
    let preparedRequest = rawRequest
    if (collectionId && rawRequest.id && rawRequest.auth) {
      const col = await store.getCollection(req.userId, collectionId)
      const savedReq = col?.requests?.find((r) => r.id === rawRequest.id)
      if (savedReq?.auth) {
        const authCopy = { ...rawRequest.auth }
        for (const field of ['token', 'password', 'value']) {
          if (authCopy[field] === MASK_VALUE && isEncrypted(savedReq.auth[field])) {
            authCopy[field] = decryptSecret(savedReq.auth[field], config.encryptionKey)
          }
        }
        preparedRequest = { ...rawRequest, auth: authCopy }
      }
    }

    let varMap = new Map()
    if (environmentId) {
      const env = await store.getEnvironment(req.userId, environmentId)
      if (!env) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Environment not found.' } })
      }
      varMap = buildVariableMap(env, (val) => decryptSecret(val, config.encryptionKey))
    }

    const resolvedReq = resolveRequestVariables(preparedRequest, varMap)

    let targetUrl
    try {
      targetUrl = buildUrlWithParams(resolvedReq.url, resolvedReq.params)
    } catch {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'URL is invalid.' } })
    }

    const headers = {}
    for (const h of resolvedReq.headers || []) {
      if (h.enabled !== false && h.key) headers[h.key] = h.value ?? ''
    }

    const auth = resolvedReq.auth
    if (auth?.type === 'bearer' && auth.token) {
      headers.Authorization = `Bearer ${auth.token}`
    } else if (auth?.type === 'basic') {
      const creds = Buffer.from(`${auth.username || ''}:${auth.password || ''}`).toString('base64')
      headers.Authorization = `Basic ${creds}`
    } else if (auth?.type === 'apikey' && auth.key) {
      if (auth.in === 'query') {
        targetUrl.searchParams.set(auth.key, auth.value ?? '')
      } else {
        headers[auth.key] = auth.value ?? ''
      }
    }

    const bodyPayload = prepareBody(resolvedReq.body, headers)
    const reqSettings = rawRequest.settings || {}
    const saveToHistory = reqSettings.saveToHistory !== false
    const started = performance.now()

    try {
      const upstream = await fetchFn(targetUrl.toString(), {
        method: resolvedReq.method,
        headers,
        body: bodyPayload,
        timeoutMs: reqSettings.timeoutMs ?? 15000,
        followRedirects: reqSettings.followRedirects ?? true,
        maxRedirects: reqSettings.maxRedirects ?? 5,
        allowLocalhost: config.allowLocalhostProxy === true
      })

      const totalMs = Math.round(performance.now() - started)
      const ctHeader = Array.isArray(upstream.headers['content-type'])
        ? upstream.headers['content-type'][0]
        : upstream.headers['content-type']
      const textLike = isTextContentType(ctHeader)
      const bodyEncoding = textLike ? 'utf8' : 'base64'
      const body = upstream.buffer.toString(bodyEncoding)

      const responsePayload = {
        status: upstream.statusCode,
        statusText: upstream.statusText || '',
        headers: upstream.headers,
        body,
        bodyEncoding,
        truncated: upstream.truncated,
        sizeBytes: upstream.sizeBytes,
        timing: { totalMs },
        resolvedUrl: upstream.resolvedUrl
      }

      responsePayload.assertionResults = runAssertions(resolvedReq.assertions, responsePayload)

      if (saveToHistory) {
        await store.addHistory(req.userId, {
          method: rawRequest.method,
          url: rawRequest.url,
          status: responsePayload.status,
          durationMs: totalMs
        })
      }

      return res.json(responsePayload)
    } catch (err) {
      if (saveToHistory && (err?.code === 'UPSTREAM_ERROR' || err?.code === 'UPSTREAM_TIMEOUT')) {
        await store.addHistory(req.userId, {
          method: rawRequest.method,
          url: rawRequest.url,
          status: 0,
          durationMs: Math.round(performance.now() - started)
        })
      }
      return next(err)
    }
  })

  return router
}
