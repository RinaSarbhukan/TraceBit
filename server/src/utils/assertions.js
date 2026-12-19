export function getJsonPath(obj, rawPath) {
  if (obj == null || !rawPath || typeof rawPath !== 'string') return { exists: false, value: undefined }
  let normalized = rawPath.trim()
  if (normalized.startsWith('$.')) normalized = normalized.slice(2)
  else if (normalized.startsWith('$')) normalized = normalized.slice(1)
  if (!normalized) return { exists: true, value: obj }

  const segments = []
  const tokenRe = /([^.[\]]+)|\[(\d+|['"][^'"]+['"])\]/g
  let match
  while ((match = tokenRe.exec(normalized)) !== null) {
    if (match[1] !== undefined) segments.push(match[1])
    else if (match[2] !== undefined) segments.push(match[2].replace(/^['"]|['"]$/g, ''))
  }

  if (segments.length === 0) return { exists: false, value: undefined }

  let current = obj
  for (const seg of segments) {
    if (current == null || typeof current !== 'object') return { exists: false, value: undefined }
    if (Array.isArray(current)) {
      const idx = Number(seg)
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return { exists: false, value: undefined }
      current = current[idx]
    } else {
      if (!Object.prototype.hasOwnProperty.call(current, seg)) return { exists: false, value: undefined }
      current = current[seg]
    }
  }
  return { exists: true, value: current }
}

function valuesMatch(actual, expected) {
  if (actual === expected) return true
  if (typeof actual === 'number' && typeof expected === 'string' && expected.trim() !== '') {
    return actual === Number(expected)
  }
  if (typeof actual === 'boolean' && typeof expected === 'string') {
    if (expected === 'true') return actual === true
    if (expected === 'false') return actual === false
  }
  if (actual === null && expected === 'null') return true
  if (typeof actual === 'object' && actual !== null && typeof expected === 'string') {
    try {
      return JSON.stringify(actual) === JSON.stringify(JSON.parse(expected))
    } catch {
      return false
    }
  }
  return String(actual) === String(expected)
}

export function runAssertions(assertions = [], response) {
  let parsed = null
  let jsonValid = false
  if (response.bodyEncoding === 'utf8' && typeof response.body === 'string') {
    try {
      parsed = JSON.parse(response.body)
      jsonValid = true
    } catch {
      parsed = null
    }
  }

  return assertions.map((assertion) => {
    let passed = false
    let actual
    const type = assertion.type

    if (type === 'status_equals') {
      actual = response.status
      passed = actual === Number(assertion.value)
    } else if (type === 'body_contains') {
      const text = typeof response.body === 'string' ? response.body : ''
      const needle = String(assertion.value ?? '')
      passed = needle.length > 0 && text.includes(needle)
      actual = passed ? `Contains "${needle}"` : 'Not found in body'
    } else if (type === 'response_time_lt') {
      actual = response.timing?.totalMs ?? 0
      passed = actual < Number(assertion.value)
    } else if (type === 'json_path_exists') {
      if (!jsonValid) {
        actual = 'Response is not valid JSON'
        passed = false
      } else {
        const res = getJsonPath(parsed, assertion.path)
        passed = res.exists && res.value !== undefined
        actual = res.exists ? res.value : undefined
      }
    } else if (type === 'json_path_equals') {
      if (!jsonValid) {
        actual = 'Response is not valid JSON'
        passed = false
      } else {
        const res = getJsonPath(parsed, assertion.path)
        actual = res.exists ? res.value : undefined
        passed = res.exists && valuesMatch(res.value, assertion.value)
      }
    } else if (type === 'header_equals') {
      const headerName = String(assertion.name || '').toLowerCase()
      const rawVal = headerName ? response.headers?.[headerName] : undefined
      actual = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal
      passed = rawVal !== undefined && String(actual) === String(assertion.value ?? '')
    }

    return {
      type,
      passed,
      actual,
      expected: assertion.value ?? assertion.path ?? null
    }
  })
}
