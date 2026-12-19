const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '')
let tokenProvider = null

async function apiRequest(path, options = {}) {
  let res
  try {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
    const token = tokenProvider ? await tokenProvider() : null
    if (token) headers.Authorization = `Bearer ${token}`
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers
    })
  } catch (cause) {
    const error = new Error('Unable to reach the Tracebit API. Check that the API server is running and reachable.')
    error.code = 'API_UNAVAILABLE'
    error.cause = cause
    throw error
  }

  if (res.status === 204) return null

  const contentType = res.headers.get('content-type') || ''
  const data = contentType.includes('application/json') ? await res.json() : await res.text()

  if (!res.ok) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`)
    err.code = data?.error?.code || 'REQUEST_ERROR'
    err.status = res.status
    err.details = data?.error?.details
    throw err
  }
  return data
}

export const api = {
  baseUrl: API_BASE,

  setTokenProvider: (provider) => {
    tokenProvider = provider
  },
  register: (credentials) =>
    apiRequest('/api/auth/register', { method: 'POST', body: JSON.stringify(credentials) }),
  login: (credentials) =>
    apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
  getCurrentUser: () => apiRequest('/api/me'),
  explainResponse: (payload) =>
    apiRequest('/api/ai/explain-response', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  sendProxy: (request, environmentId = null, collectionId = null) =>
    apiRequest('/api/proxy/send', {
      method: 'POST',
      body: JSON.stringify({ request, environmentId, collectionId })
    }),

  listCollections: () => apiRequest('/api/collections'),
  getCollection: (id) => apiRequest(`/api/collections/${id}`),
  createCollection: (name) =>
    apiRequest('/api/collections', { method: 'POST', body: JSON.stringify({ name }) }),
  renameCollection: (id, name) =>
    apiRequest(`/api/collections/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }),
  deleteCollection: (id) => apiRequest(`/api/collections/${id}`, { method: 'DELETE' }),

  saveNewRequest: (collectionId, request) =>
    apiRequest(`/api/collections/${collectionId}/requests`, {
      method: 'POST',
      body: JSON.stringify(request)
    }),
  updateRequest: (collectionId, requestId, request) =>
    apiRequest(`/api/collections/${collectionId}/requests/${requestId}`, {
      method: 'PUT',
      body: JSON.stringify(request)
    }),
  deleteRequest: (collectionId, requestId) =>
    apiRequest(`/api/collections/${collectionId}/requests/${requestId}`, { method: 'DELETE' }),

  importPostman: (json) =>
    apiRequest('/api/collections/import', { method: 'POST', body: JSON.stringify(json) }),
  downloadCollection: async (id, name) => {
    const exported = await apiRequest(`/api/collections/${id}/export`)
    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' })
    const downloadUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = downloadUrl
    link.download = `${String(name || 'collection').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'collection'}.postman_collection.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 0)
  },

  listEnvironments: () => apiRequest('/api/environments'),
  createEnvironment: (payload) =>
    apiRequest('/api/environments', { method: 'POST', body: JSON.stringify(payload) }),
  updateEnvironment: (id, payload) =>
    apiRequest(`/api/environments/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteEnvironment: (id) => apiRequest(`/api/environments/${id}`, { method: 'DELETE' }),

  listHistory: () => apiRequest('/api/history'),
  clearHistory: () => apiRequest('/api/history', { method: 'DELETE' }),

  startDetect: (url, options = {}) =>
    apiRequest('/api/detect', { method: 'POST', body: JSON.stringify({ url, ...options }) }),
  getDetectJob: (id) => apiRequest(`/api/detect/${id}`),

  // Monitoring (Part 2)
  listMonitors: () => apiRequest('/api/monitors'),
  createMonitor: (payload) =>
    apiRequest('/api/monitors', { method: 'POST', body: JSON.stringify(payload) }),
  updateMonitor: (id, payload) =>
    apiRequest(`/api/monitors/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteMonitor: (id) => apiRequest(`/api/monitors/${id}`, { method: 'DELETE' }),
  pauseMonitor: (id) => apiRequest(`/api/monitors/${id}/pause`, { method: 'POST' }),
  resumeMonitor: (id) => apiRequest(`/api/monitors/${id}/resume`, { method: 'POST' }),
  checkMonitorNow: (id) => apiRequest(`/api/monitors/${id}/check`, { method: 'POST' }),
  getMonitorResults: (id, limit = 40) => apiRequest(`/api/monitors/${id}/results?limit=${limit}`),
  getMonitorIncidents: (id, limit = 20) => apiRequest(`/api/monitors/${id}/incidents?limit=${limit}`),
  getMonitorStats: (id, range = '24h') => apiRequest(`/api/monitors/${id}/stats?range=${range}`),
  getPublicStatus: () => apiRequest('/api/status')
}
