import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../src/app.js'
import { sanitizeResponseBody } from '../src/modules/ai/routes.js'

async function startTestServer({ groqApiKey = 'test-groq-key', groqFetch } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracebit-ai-'))
  const { app, scheduler } = createApp({
    authDisabled: true,
    groqFetch,
    config: {
      dataFile: path.join(tmpDir, 'store.json'),
      disableRateLimit: true,
      groqApiKey,
      groqModel: 'openai/gpt-oss-20b'
    }
  })
  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, () => resolve(listeningServer))
  })

  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      scheduler.stop()
      await new Promise((resolve) => server.close(resolve))
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  }
}

test('AI explanation redacts sensitive JSON values and email addresses', () => {
  const sanitized = sanitizeResponseBody(JSON.stringify({
    error: 'Authorization: Bearer abc.def.ghi',
    access_token: 'secret-token',
    user: { email: 'person@example.com', name: 'Example User' }
  }))

  assert.equal(sanitized, JSON.stringify({
    error: 'Authorization: [REDACTED]',
    access_token: '[REDACTED]',
    user: { email: '[REDACTED_EMAIL]', name: 'Example User' }
  }))
  assert.equal(sanitizeResponseBody('binary-secret', 'base64'), '[Binary response body omitted]')
})

test('AI response route sends only sanitized response context to Groq', async () => {
  let upstreamRequest
  const srv = await startTestServer({
    groqFetch: async (url, options) => {
      upstreamRequest = { url, options }
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'The API returned a client error.' } }]
        })
      }
    }
  })

  try {
    const response = await fetch(`${srv.baseUrl}/api/ai/explain-response`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 422,
        statusText: 'Unprocessable Entity',
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'Invalid input',
          password: 'dont-send-this',
          email: 'person@example.com'
        }),
        bodyEncoding: 'utf8'
      })
    })

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      explanation: 'The API returned a client error.',
      model: 'openai/gpt-oss-20b',
      bodyTruncated: false
    })
    assert.equal(upstreamRequest.url, 'https://api.groq.com/openai/v1/chat/completions')
    assert.equal(upstreamRequest.options.headers.Authorization, 'Bearer test-groq-key')
    const submitted = JSON.parse(upstreamRequest.options.body)
    const prompt = submitted.messages[1].content
    assert.match(prompt, /HTTP status: 422 Unprocessable Entity/)
    assert.match(prompt, /\[REDACTED\]/)
    assert.doesNotMatch(prompt, /dont-send-this|person@example\.com/)
    assert.match(submitted.messages[0].content, /untrusted data/)
  } finally {
    await srv.close()
  }
})

test('AI response route reports missing configuration without contacting Groq', async () => {
  let upstreamCalled = false
  const srv = await startTestServer({
    groqApiKey: '',
    groqFetch: async () => {
      upstreamCalled = true
      throw new Error('Should not be called')
    }
  })

  try {
    const response = await fetch(`${srv.baseUrl}/api/ai/explain-response`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 200 })
    })

    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'AI_NOT_CONFIGURED')
    assert.equal(upstreamCalled, false)
  } finally {
    await srv.close()
  }
})

test('AI response route returns a clear error when Groq rejects the request', async () => {
  const srv = await startTestServer({
    groqFetch: async () => ({ ok: false, status: 401 })
  })

  try {
    const response = await fetch(`${srv.baseUrl}/api/ai/explain-response`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 500 })
    })

    assert.equal(response.status, 502)
    assert.match((await response.json()).error.message, /HTTP 401/)
  } finally {
    await srv.close()
  }
})
