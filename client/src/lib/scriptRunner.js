function formatLogArgs(args) {
  return args
    .map((arg) => {
      if (typeof arg === 'string') return arg
      try {
        return JSON.stringify(arg)
      } catch {
        return String(arg)
      }
    })
    .join(' ')
}

function createExpect(actual) {
  return {
    toBe(expected) {
      if (actual !== expected) {
        throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
      }
    },
    toEqual(expected) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
      }
    },
    toContain(item) {
      const ok =
        typeof actual === 'string'
          ? actual.includes(String(item))
          : Array.isArray(actual)
            ? actual.includes(item)
            : false
      if (!ok) throw new Error(`Expected ${JSON.stringify(actual)} to contain ${JSON.stringify(item)}`)
    },
    toBeDefined() {
      if (actual === undefined) throw new Error('Expected value to be defined')
    },
    toBeLessThan(limit) {
      if (!(Number(actual) < Number(limit))) {
        throw new Error(`Expected ${actual} to be less than ${limit}`)
      }
    },
    toBeGreaterThan(limit) {
      if (!(Number(actual) > Number(limit))) {
        throw new Error(`Expected ${actual} to be greater than ${limit}`)
      }
    }
  }
}

function applyLocalVars(str, varsMap) {
  if (typeof str !== 'string' || varsMap.size === 0) return str
  return str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key) =>
    varsMap.has(key) ? varsMap.get(key) : match
  )
}

export function runPreRequestScript(code, request, initialVars = {}) {
  const cloned = structuredClone(request)
  const logs = []
  if (!code || !code.trim()) return { request: cloned, logs, error: null }

  const varsMap = new Map(Object.entries(initialVars))
  const runtimeVars = new Map()

  const pp = {
    request: {
      method: cloned.method,
      url: cloned.url,
      setUrl(nextUrl) {
        cloned.url = String(nextUrl)
      },
      setHeader(key, value) {
        const k = String(key)
        const existing = cloned.headers.find((h) => h.key.toLowerCase() === k.toLowerCase())
        if (existing) {
          existing.value = String(value)
          existing.enabled = true
        } else {
          cloned.headers.push({ key: k, value: String(value), enabled: true })
        }
      },
      setParam(key, value) {
        const k = String(key)
        const existing = cloned.params.find((p) => p.key.toLowerCase() === k.toLowerCase())
        if (existing) {
          existing.value = String(value)
          existing.enabled = true
        } else {
          cloned.params.push({ key: k, value: String(value), enabled: true })
        }
      }
    },
    variables: {
      get(key) {
        return runtimeVars.has(key) ? runtimeVars.get(key) : varsMap.get(key)
      },
      set(key, value) {
        runtimeVars.set(String(key), String(value ?? ''))
      }
    }
  }

  const sandboxConsole = {
    log: (...args) => logs.push({ level: 'log', text: formatLogArgs(args) }),
    warn: (...args) => logs.push({ level: 'warn', text: formatLogArgs(args) }),
    error: (...args) => logs.push({ level: 'error', text: formatLogArgs(args) })
  }

  try {
    const fn = new Function('pp', 'console', `"use strict";\n${code}`)
    fn(pp, sandboxConsole)
  } catch (err) {
    return { request: cloned, logs, error: err?.message || 'Pre-request script error' }
  }

  if (runtimeVars.size > 0) {
    cloned.url = applyLocalVars(cloned.url, runtimeVars)
    cloned.headers = cloned.headers.map((h) => ({
      ...h,
      key: applyLocalVars(h.key, runtimeVars),
      value: applyLocalVars(h.value, runtimeVars)
    }))
    cloned.params = cloned.params.map((p) => ({
      ...p,
      key: applyLocalVars(p.key, runtimeVars),
      value: applyLocalVars(p.value, runtimeVars)
    }))
    if (cloned.body?.content) {
      cloned.body.content = applyLocalVars(cloned.body.content, runtimeVars)
    }
  }

  return { request: cloned, logs, error: null }
}

export function runPostResponseScript(code, response, initialVars = {}) {
  const logs = []
  const tests = []
  if (!code || !code.trim()) return { tests, logs, error: null }

  const varsMap = new Map(Object.entries(initialVars))

  const pp = {
    response: {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers || {},
      body: response.body || '',
      timeMs: response.timing?.totalMs ?? 0,
      json() {
        return JSON.parse(response.body)
      }
    },
    variables: {
      get(key) {
        return varsMap.get(key)
      }
    },
    test(name, fn) {
      try {
        fn()
        tests.push({ name: String(name), passed: true, error: null })
      } catch (err) {
        tests.push({ name: String(name), passed: false, error: err?.message || 'Assertion failed' })
      }
    },
    expect: createExpect
  }

  const sandboxConsole = {
    log: (...args) => logs.push({ level: 'log', text: formatLogArgs(args) }),
    warn: (...args) => logs.push({ level: 'warn', text: formatLogArgs(args) }),
    error: (...args) => logs.push({ level: 'error', text: formatLogArgs(args) })
  }

  try {
    const fn = new Function('pp', 'console', `"use strict";\n${code}`)
    fn(pp, sandboxConsole)
    return { tests, logs, error: null }
  } catch (err) {
    return { tests, logs, error: err?.message || 'Post-response script error' }
  }
}
