import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { getConfig } from '../src/config/env.js'
import { encryptSecret, decryptSecret } from '../src/utils/crypto.js'
import { resolveRequestVariables } from '../src/utils/variables.js'
import { runAssertions } from '../src/utils/assertions.js'
import { normalizePath, dedupeEndpoints } from '../src/utils/normalizePath.js'
import { parsePostmanCollection, exportPostmanCollection } from '../src/modules/collections/postman.js'
import { parseOpenApiSpec, extractEndpointsFromCode, runDetectJob } from '../src/modules/detect/service.js'

test('rate limiting defaults off outside production and on in production', () => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalDisableRateLimit = process.env.DISABLE_RATE_LIMIT
  try {
    delete process.env.DISABLE_RATE_LIMIT
    process.env.NODE_ENV = 'development'
    assert.equal(getConfig().disableRateLimit, true)

    process.env.NODE_ENV = 'production'
    assert.equal(getConfig().disableRateLimit, false)

    process.env.DISABLE_RATE_LIMIT = 'true'
    assert.equal(getConfig().disableRateLimit, true)

    process.env.DISABLE_RATE_LIMIT = 'false'
    process.env.NODE_ENV = 'development'
    assert.equal(getConfig().disableRateLimit, false)
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
    if (originalDisableRateLimit === undefined) delete process.env.DISABLE_RATE_LIMIT
    else process.env.DISABLE_RATE_LIMIT = originalDisableRateLimit
  }
})

test('AES-256-GCM encryptSecret and decryptSecret round-trip', () => {
  const key = crypto.randomBytes(32)
  const cipher = encryptSecret('super-secret-token', key)
  assert.ok(cipher.startsWith('enc:v1:'))
  assert.notEqual(cipher, 'super-secret-token')
  assert.equal(decryptSecret(cipher, key), 'super-secret-token')
})

test('resolveRequestVariables substitutes {{vars}} in url, headers, params, body, and auth', () => {
  const map = new Map([
    ['baseUrl', 'https://api.example.com'],
    ['token', 'abc123'],
    ['userId', '42']
  ])
  const resolved = resolveRequestVariables(
    {
      method: 'POST',
      url: '{{baseUrl}}/users/{{userId}}',
      headers: [{ key: 'X-Custom', value: 'v-{{userId}}', enabled: true }],
      params: [{ key: 'ref', value: '{{userId}}', enabled: true }],
      body: { type: 'json', content: '{"id":"{{userId}}"}' },
      auth: { type: 'bearer', token: '{{token}}' }
    },
    map
  )
  assert.equal(resolved.url, 'https://api.example.com/users/42')
  assert.equal(resolved.headers[0].value, 'v-42')
  assert.equal(resolved.params[0].value, '42')
  assert.equal(resolved.body.content, '{"id":"42"}')
  assert.equal(resolved.auth.token, 'abc123')
})

test('runAssertions evaluates all 6 assertion types including nested JSON paths', () => {
  const response = {
    status: 201,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req-99' },
    body: JSON.stringify({ data: { users: [{ id: 7, active: true, name: 'Ada' }] } }),
    bodyEncoding: 'utf8',
    timing: { totalMs: 84 }
  }
  const results = runAssertions(
    [
      { type: 'status_equals', value: 201 },
      { type: 'json_path_exists', path: '$.data.users[0].name' },
      { type: 'json_path_equals', path: 'data.users[0].id', value: '7' },
      { type: 'json_path_equals', path: 'data.users[0].active', value: 'true' },
      { type: 'header_equals', name: 'X-Request-Id', value: 'req-99' },
      { type: 'body_contains', value: 'Ada' },
      { type: 'response_time_lt', value: 150 }
    ],
    response
  )
  assert.equal(results.length, 7)
  assert.ok(results.every((r) => r.passed), `Expected all assertions to pass: ${JSON.stringify(results)}`)
})

test('normalizePath and dedupeEndpoints collapse IDs and prefer OpenAPI', () => {
  assert.equal(normalizePath('/api/users/12345'), '/api/users/:id')
  assert.equal(normalizePath('/orders/550e8400-e29b-41d4-a716-446655440000'), '/orders/:id')
  const deduped = dedupeEndpoints([
    { method: 'GET', path: '/api/users/99', source: 'js', confidence: 'medium' },
    { method: 'GET', path: '/api/users/{id}', source: 'openapi', confidence: 'high' }
  ])
  assert.equal(deduped.length, 1)
  assert.equal(deduped[0].source, 'openapi')
  assert.equal(deduped[0].path, '/api/users/:id')
})

test('Postman v2.1 collection export and import round-trip preserves requests', () => {
  const original = {
    name: 'My API',
    requests: [
      {
        name: 'Create item',
        method: 'POST',
        url: 'https://api.example.com/items',
        headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
        params: [{ key: 'dryRun', value: 'true', enabled: true }],
        body: { type: 'json', content: '{"title":"hello"}' },
        auth: { type: 'apikey', key: 'X-Api-Key', value: 'secret', in: 'header' },
        assertions: []
      }
    ]
  }
  const postmanJson = exportPostmanCollection(original)
  const imported = parsePostmanCollection(postmanJson)
  assert.equal(imported.name, 'My API')
  assert.equal(imported.requests.length, 1)
  assert.equal(imported.requests[0].method, 'POST')
  assert.equal(imported.requests[0].auth.type, 'apikey')
  assert.equal(imported.requests[0].body.type, 'json')
})

test('OpenAPI parser and JS endpoint extractor extract GET and unverified non-GET endpoints', () => {
  const spec = {
    paths: {
      '/api/users/{id}': { get: { summary: 'Get user' }, delete: { summary: 'Delete user' } }
    }
  }
  const oa = parseOpenApiSpec(spec)
  assert.equal(oa.length, 2)
  assert.equal(oa.find((e) => e.method === 'DELETE').unverified, true)

  const jsCode = `
    fetch('/api/products/42');
    axios.post('/api/orders', payload);
    api.put('/api/users/42', payload);
    client.delete('/v1/sessions/42');
    fetch(\`/api/products/\${productId}\`, { method: 'DELETE' });
    apiClient.patch(\`/api/users/\${userId}\`, payload);
    fetch('https://backend.example.com/v1/health');
    fetch(\`\${API_BASE}/api/metrics\`);
  `
  const jsFound = extractEndpointsFromCode(jsCode, 'js')
  assert.ok(jsFound.some((e) => e.method === 'GET' && e.path === '/api/products/:id'))
  assert.ok(jsFound.some((e) => e.method === 'POST' && e.path === '/api/orders' && e.unverified))
  assert.ok(jsFound.some((e) => e.method === 'PUT' && e.path === '/api/users/:id' && e.unverified))
  assert.ok(jsFound.some((e) => e.method === 'DELETE' && e.path === '/v1/sessions/:id' && e.unverified))
  assert.ok(jsFound.some((e) => e.method === 'DELETE' && e.path === '/api/products/:id' && e.unverified))
  assert.ok(jsFound.some((e) => e.method === 'PATCH' && e.path === '/api/users/:id' && e.unverified))
  assert.ok(jsFound.some((e) => e.fullUrl === 'https://backend.example.com/v1/health'))
  assert.ok(jsFound.some((e) => e.path === '/api/metrics'))

  const specWithServer = {
    servers: [{ url: 'https://petstore3.swagger.io/api/v3' }],
    paths: { '/pet/findByStatus': { get: { summary: 'Find pets' } } }
  }
  const serverParsed = parseOpenApiSpec(specWithServer, 'https://petstore3.swagger.io')
  assert.equal(serverParsed[0].path, '/api/v3/pet/findByStatus')
})

test('endpoint detection merges multiple OpenAPI specs with endpoints from page scripts', async () => {
  const responses = new Map([
    ['https://example.com/openapi.json', {
      statusCode: 200,
      buffer: Buffer.from(JSON.stringify({ paths: { '/api/first': { get: {} } } }))
    }],
    ['https://example.com/swagger.json', {
      statusCode: 200,
      buffer: Buffer.from(JSON.stringify({ paths: { '/api/second': { post: {} } } }))
    }],
    ['https://example.com/', {
      statusCode: 200,
      buffer: Buffer.from(
        '<a href="/docs">Docs</a><form method="post" action="/submit"></form><script src="/assets/app.js"></script>'
      )
    }],
    ['https://example.com/assets/app.js', {
      statusCode: 200,
      buffer: Buffer.from("api.get('/api/from-client')")
    }],
    ['https://example.com/docs', {
      statusCode: 200,
      buffer: Buffer.from('<script src="/assets/docs.js"></script>')
    }],
    ['https://example.com/assets/docs.js', {
      statusCode: 200,
      buffer: Buffer.from("axios.post('/api/from-docs', payload)")
    }]
  ])
  let update
  await runDetectJob({
    job: { id: 'detect-1', url: 'https://example.com/', createCollection: false },
    userId: 'test-user',
    store: {
      async updateDetectJob(_id, data) {
        update = data
      }
    },
    async fetchFn(url) {
      return responses.get(url) || { statusCode: 404, buffer: Buffer.from('Not found') }
    }
  })

  assert.equal(update.status, 'ready')
  assert.deepEqual(
    update.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort(),
    [
      'GET /',
      'GET /api/first',
      'GET /api/from-client',
      'GET /docs',
      'POST /api/from-docs',
      'POST /api/second',
      'POST /submit'
    ]
  )
})
