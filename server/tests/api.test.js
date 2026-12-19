import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../src/app.js'

async function startTestServer(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracebit-test-'))
  const dataFile = path.join(tmpDir, 'store.json')
  const { config: configOverrides, ...appOverrides } = overrides
  const { app } = createApp({
    config: { dataFile, disableRateLimit: true, ...configOverrides },
    authDisabled: true,
    ...appOverrides
  })
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise((r) => server.close(r))
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  }
}

test('CORS allows only configured frontend origins', async () => {
  const srv = await startTestServer({
    config: { clientOrigin: 'https://tracebit.example, https://preview.tracebit.example' }
  })

  try {
    for (const origin of ['https://tracebit.example', 'https://preview.tracebit.example']) {
      const response = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization'
        }
      })
      assert.equal(response.headers.get('access-control-allow-origin'), origin)
    }

    const untrustedOrigin = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://untrusted.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,authorization'
      }
    })
    assert.equal(untrustedOrigin.headers.get('access-control-allow-origin'), null)
  } finally {
    await srv.close()
  }
})

test('API Tester integration: proxy, environments, collections, history, and detect', async () => {
  const capturedUpstream = []
  const mockFetch = async (url, opts) => {
    capturedUpstream.push({ url, opts })
    if (url.endsWith('/openapi.json')) {
      return {
        statusCode: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        buffer: Buffer.from(JSON.stringify({
          paths: {
            '/api/health': { get: { summary: 'Health check' } },
            '/api/items': { post: { summary: 'Create item' } }
          }
        })),
        sizeBytes: 120,
        truncated: false,
        resolvedUrl: url
      }
    }
    return {
      statusCode: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json', 'x-env': 'prod' },
      buffer: Buffer.from(JSON.stringify({ ok: true, user: { name: 'Aditya' } })),
      sizeBytes: 38,
      truncated: false,
      resolvedUrl: url
    }
  }

  const srv = await startTestServer({
    config: { allowLocalhostProxy: true },
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
  })

  try {
    // 1. Health
    const health = await fetch(`${srv.baseUrl}/health`).then((r) => r.json())
    assert.equal(health.status, 'ok')

    // 2. Environment CRUD with secret masking & preservation
    const envCreate = await fetch(`${srv.baseUrl}/api/environments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Production',
        variables: [
          { key: 'baseUrl', value: 'https://api.example.com', secret: false },
          { key: 'apiKey', value: 'secret-999', secret: true }
        ]
      })
    })
    assert.equal(envCreate.status, 201)
    const env = await envCreate.json()
    assert.equal(env.variables[1].value, '********')

    // 3. Proxy send using {{variables}}, apikey auth, and all assertions
    const proxyRes = await fetch(`${srv.baseUrl}/api/proxy/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        environmentId: env.id,
        request: {
          name: 'Get profile',
          method: 'GET',
          url: '{{baseUrl}}/profile',
          headers: [],
          params: [{ key: 'expand', value: 'true', enabled: true }],
          body: { type: 'none', content: '' },
          auth: { type: 'apikey', key: 'X-Key', value: '{{apiKey}}', in: 'header' },
          assertions: [
            { type: 'status_equals', value: 200 },
            { type: 'json_path_equals', path: 'user.name', value: 'Aditya' },
            { type: 'header_equals', name: 'x-env', value: 'prod' }
          ]
        }
      })
    })
    assert.equal(proxyRes.status, 200)
    const proxyData = await proxyRes.json()
    assert.ok(proxyData.assertionResults.every((a) => a.passed))
    assert.equal(capturedUpstream[0].opts.allowLocalhost, true)
    assert.equal(capturedUpstream[0].url, 'https://api.example.com/profile?expand=true')
    assert.equal(capturedUpstream[0].opts.headers['X-Key'], 'secret-999')

    // 4. History recorded with unresolved URL & can be cleared
    const hist = await fetch(`${srv.baseUrl}/api/history`).then((r) => r.json())
    assert.equal(hist.items.length, 1)
    assert.equal(hist.items[0].url, '{{baseUrl}}/profile')
    const delHist = await fetch(`${srv.baseUrl}/api/history`, { method: 'DELETE' })
    assert.equal(delHist.status, 204)

    // 5. Collections & requests CRUD + user isolation
    const colRes = await fetch(`${srv.baseUrl}/api/collections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Core API' })
    })
    assert.equal(colRes.status, 201)
    const col = await colRes.json()

    // Another user sees 404
    const otherUserRes = await fetch(`${srv.baseUrl}/api/collections/${col.id}`, {
      headers: { 'x-tracebit-user': 'other-user' }
    })
    assert.equal(otherUserRes.status, 404)

    // Add & update request
    const addReq = await fetch(`${srv.baseUrl}/api/collections/${col.id}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'GET', url: 'https://api.example.com/v1' })
    }).then((r) => r.json())

    const updReq = await fetch(`${srv.baseUrl}/api/collections/${col.id}/requests/${addReq.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Updated req', method: 'POST', url: 'https://api.example.com/v2' })
    }).then((r) => r.json())
    assert.equal(updReq.name, 'Updated req')
    assert.equal(updReq.method, 'POST')

    // 6. Endpoint auto-detection
    const detectStart = await fetch(`${srv.baseUrl}/api/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://api.example.com' })
    })
    assert.equal(detectStart.status, 202)
    const jobInit = await detectStart.json()

    let jobResult
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 25))
      jobResult = await fetch(`${srv.baseUrl}/api/detect/${jobInit.id}`).then((r) => r.json())
      if (jobResult.status === 'ready') break
    }
    assert.equal(jobResult.status, 'ready')
    assert.ok(jobResult.collectionId)
    assert.equal(jobResult.endpoints.length, 2)
    const detectedCol = await fetch(`${srv.baseUrl}/api/collections/${jobResult.collectionId}`).then((r) => r.json())
    assert.equal(detectedCol.source, 'detected')
    assert.equal(detectedCol.requests.length, 1) // Only GET created as runnable

    // Monitor discovery returns endpoints without creating an API collection.
    const monitorDetectStart = await fetch(`${srv.baseUrl}/api/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://api.example.com', createCollection: false })
    })
    assert.equal(monitorDetectStart.status, 202)
    const monitorJobInit = await monitorDetectStart.json()

    let monitorJobResult
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 25))
      monitorJobResult = await fetch(`${srv.baseUrl}/api/detect/${monitorJobInit.id}`).then((r) => r.json())
      if (monitorJobResult.status === 'ready') break
    }
    assert.equal(monitorJobResult.status, 'ready')
    assert.equal(monitorJobResult.collectionId, null)
    assert.equal(monitorJobResult.endpoints.length, 2)
    const detectedGet = monitorJobResult.endpoints.find((endpoint) => endpoint.method === 'GET')
    const createdMonitorRes = await fetch(`${srv.baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `${detectedGet.method} ${detectedGet.path}`,
        url: `https://api.example.com${detectedGet.path}`,
        method: detectedGet.method,
        intervalSec: 300
      })
    })
    assert.equal(createdMonitorRes.status, 201)
    assert.equal((await createdMonitorRes.json()).url, `https://api.example.com${detectedGet.path}`)
  } finally {
    await srv.close()
  }
})
