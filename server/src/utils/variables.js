export function buildVariableMap(environment, decryptFn) {
  const map = new Map()
  if (!environment || !Array.isArray(environment.variables)) return map
  for (const item of environment.variables) {
    if (!item || !item.key) continue
    const val = item.secret && decryptFn ? decryptFn(item.value) : String(item.value ?? '')
    map.set(item.key, val)
  }
  return map
}

export function resolveVariables(input, varMap) {
  if (typeof input !== 'string' || !varMap || varMap.size === 0) return input
  return input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, name) => {
    return varMap.has(name) ? varMap.get(name) : match
  })
}

export function resolveRequestVariables(request, varMap) {
  if (!varMap || varMap.size === 0) return request
  const resolveKV = (rows = []) =>
    rows.map((row) => ({
      ...row,
      key: resolveVariables(row.key, varMap),
      value: resolveVariables(row.value, varMap)
    }))

  const auth = request.auth ? { ...request.auth } : { type: 'none' }
  if (auth.token !== undefined) auth.token = resolveVariables(auth.token, varMap)
  if (auth.username !== undefined) auth.username = resolveVariables(auth.username, varMap)
  if (auth.password !== undefined) auth.password = resolveVariables(auth.password, varMap)
  if (auth.key !== undefined) auth.key = resolveVariables(auth.key, varMap)
  if (auth.value !== undefined) auth.value = resolveVariables(auth.value, varMap)

  const body = request.body
    ? { ...request.body, content: resolveVariables(request.body.content || '', varMap) }
    : { type: 'none', content: '' }

  return {
    ...request,
    url: resolveVariables(request.url, varMap),
    headers: resolveKV(request.headers),
    params: resolveKV(request.params),
    body,
    auth
  }
}
