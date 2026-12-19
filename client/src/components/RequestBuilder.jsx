import { useRef, useState } from 'react'
import { useTabIndicator } from '../lib/spring.js'
import { Dropdown } from './Dropdown.jsx'

const METHOD_OPTIONS = [
  { value: 'GET', label: 'GET', tone: 'get' },
  { value: 'POST', label: 'POST', tone: 'post' },
  { value: 'PUT', label: 'PUT', tone: 'put' },
  { value: 'PATCH', label: 'PATCH', tone: 'patch' },
  { value: 'DELETE', label: 'DELETE', tone: 'delete' },
  { value: 'HEAD', label: 'HEAD', tone: 'muted' },
  { value: 'OPTIONS', label: 'OPTIONS', tone: 'muted' }
]
const REQUEST_TABS = ['Params', 'Headers', 'Body', 'Auth', 'Assertions', 'Scripts', 'Settings']

const REDIRECT_OPTIONS = [
  { value: 0, label: '0 redirects' },
  { value: 1, label: '1 redirect' },
  { value: 2, label: '2 redirects' },
  { value: 3, label: '3 redirects' },
  { value: 5, label: '5 redirects (max)' }
]

const PRE_SNIPPETS = [
  {
    label: 'Set header',
    code: `pp.request.setHeader('X-Trace-Id', Date.now());`
  },
  {
    label: 'Set variable',
    code: `pp.variables.set('timestamp', Date.now());`
  }
]

const POST_SNIPPETS = [
  {
    label: 'Status 200',
    code: `pp.test('Status is 200', () => {\n  pp.expect(pp.response.status).toBe(200);\n});`
  },
  {
    label: 'JSON check',
    code: `pp.test('Has JSON data', () => {\n  const data = pp.response.json();\n  pp.expect(data).toBeDefined();\n});`
  },
  {
    label: 'Log output',
    code: `console.log('Status:', pp.response.status, 'Time:', pp.response.timeMs, 'ms');`
  }
]

const AUTH_OPTIONS = [
  { value: 'none', label: 'No Auth' },
  { value: 'bearer', label: 'Bearer Token' },
  { value: 'basic', label: 'Basic Auth' },
  { value: 'apikey', label: 'API Key' }
]

const APIKEY_LOCATIONS = [
  { value: 'header', label: 'Header' },
  { value: 'query', label: 'Query' }
]

const ASSERTION_TYPES = [
  { value: 'status_equals', label: 'Status equals' },
  { value: 'json_path_equals', label: 'JSON path equals' },
  { value: 'json_path_exists', label: 'JSON path exists' },
  { value: 'header_equals', label: 'Header equals' },
  { value: 'body_contains', label: 'Body contains' },
  { value: 'response_time_lt', label: 'Time < (ms)' }
]

export function RequestBuilder({
  request,
  onChange,
  tab,
  onTabChange,
  onSend,
  onSave,
  loading,
  saving,
  isSavedRequest
}) {
  const [scriptStage, setScriptStage] = useState('preRequest')
  const tabBarRef = useRef(null)
  const scripts = request.scripts || { preRequest: '', postResponse: '' }
  const settings = request.settings || {
    timeoutMs: 15000,
    followRedirects: true,
    maxRedirects: 5,
    saveToHistory: true
  }
  const hasScripts = Boolean(scripts.preRequest?.trim() || scripts.postResponse?.trim())
  const hasCustomSettings =
    settings.timeoutMs !== 15000 ||
    settings.followRedirects === false ||
    settings.maxRedirects !== 5 ||
    settings.saveToHistory === false

  const indicator = useTabIndicator(tabBarRef, tab, [
    request.params.length,
    request.headers.length,
    request.assertions.length
  ])

  function updateRow(key, index, field, value) {
    const rows = [...request[key]]
    rows[index] = { ...rows[index], [field]: value }
    onChange({ ...request, [key]: rows })
  }

  function addRow(key) {
    onChange({
      ...request,
      [key]: [...request[key], { key: '', value: '', enabled: true }]
    })
  }

  function removeRow(key, index) {
    onChange({
      ...request,
      [key]: request[key].filter((_, i) => i !== index)
    })
  }

  function updateAssertion(index, patch) {
    onChange({
      ...request,
      assertions: request.assertions.map((a, i) => (i === index ? { ...a, ...patch } : a))
    })
  }

  function changeAssertionType(index, nextType) {
    let replacement = { type: nextType }
    if (nextType === 'status_equals') replacement = { type: nextType, value: 200 }
    else if (nextType === 'response_time_lt') replacement = { type: nextType, value: 500 }
    else if (nextType === 'body_contains') replacement = { type: nextType, value: '' }
    else if (nextType === 'json_path_exists') replacement = { type: nextType, path: 'id' }
    else if (nextType === 'json_path_equals') replacement = { type: nextType, path: 'id', value: '' }
    else if (nextType === 'header_equals') replacement = { type: nextType, name: 'content-type', value: '' }

    onChange({
      ...request,
      assertions: request.assertions.map((a, i) => (i === index ? replacement : a))
    })
  }

  function addAssertion() {
    onChange({
      ...request,
      assertions: [...request.assertions, { type: 'status_equals', value: 200 }]
    })
  }

  function removeAssertion(index) {
    onChange({
      ...request,
      assertions: request.assertions.filter((_, i) => i !== index)
    })
  }

  function formatJsonBody() {
    try {
      const parsed = JSON.parse(request.body.content || '{}')
      onChange({
        ...request,
        body: { ...request.body, content: JSON.stringify(parsed, null, 2) }
      })
    } catch {
      // Keep invalid JSON intact
    }
  }

  function handleUrlKeyDown(e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      onSend()
    }
  }

  function renderKvEditor(key) {
    const rows = request[key]
    return (
      <div className="key-value">
        {rows.map((row, index) => (
          <div className="kv-row" key={index}>
            <input
              type="checkbox"
              checked={row.enabled !== false}
              onChange={(e) => updateRow(key, index, 'enabled', e.target.checked)}
              aria-label="Enable row"
            />
            <input
              value={row.key}
              placeholder={key === 'params' ? 'Param' : 'Header'}
              onChange={(e) => updateRow(key, index, 'key', e.target.value)}
            />
            <input
              value={row.value}
              placeholder="Value"
              onChange={(e) => updateRow(key, index, 'value', e.target.value)}
            />
            <button
              type="button"
              className="icon-button"
              onClick={() => removeRow(key, index)}
              title="Remove"
            >
              ×
            </button>
          </div>
        ))}
        <button type="button" className="add-row" onClick={() => addRow(key)}>
          + Add {key === 'params' ? 'parameter' : 'header'}
        </button>
      </div>
    )
  }

  return (
    <div className="builder-pane">
      <div className="request-bar">
        <Dropdown
          value={request.method}
          options={METHOD_OPTIONS}
          onChange={(method) => onChange({ ...request, method })}
          ariaLabel="HTTP Method"
          triggerClassName={`method-select ${request.method.toLowerCase()}`}
        />

        <input
          className="url-input"
          value={request.url}
          onChange={(e) => onChange({ ...request, url: e.target.value })}
          onKeyDown={handleUrlKeyDown}
          placeholder="https://api.example.com/resource"
          aria-label="Request URL"
        />

        <button
          type="button"
          className="send-button"
          onClick={onSend}
          disabled={loading}
          title="Send (Ctrl/Cmd + Enter)"
        >
          {loading ? 'Sending…' : 'Send'}
        </button>

        <button type="button" className="save-button" onClick={onSave} disabled={saving}>
          {saving ? 'Saving…' : isSavedRequest ? 'Update' : 'Save'}
        </button>
      </div>

      <div className="request-tabs" ref={tabBarRef}>
        {indicator.ready && (
          <div
            className="tab-spring-indicator"
            style={{
              transform: `translate3d(${indicator.x}px, 0, 0)`,
              width: `${indicator.width}px`
            }}
          />
        )}
        {REQUEST_TABS.map((name) => {
          const count =
            name === 'Params'
              ? request.params.filter((p) => p.enabled !== false && p.key).length
              : name === 'Headers'
                ? request.headers.filter((h) => h.enabled !== false && h.key).length
                : name === 'Assertions'
                  ? request.assertions.length
                  : 0
          const showDot =
            (name === 'Scripts' && hasScripts) || (name === 'Settings' && hasCustomSettings)
          return (
            <button
              type="button"
              key={name}
              data-tab-key={name}
              className={tab === name ? 'active' : ''}
              onClick={() => onTabChange(name)}
            >
              <span>{name}</span>
              {count > 0 && <span className="count">{count}</span>}
              {showDot && <span className="tab-dot" />}
            </button>
          )
        })}
      </div>

      <div className="request-panel">
        {tab === 'Params' && renderKvEditor('params')}
        {tab === 'Headers' && renderKvEditor('headers')}
        {tab === 'Body' && (
          <div className="body-editor">
            <div className="body-types">
              <div className="body-type-radios">
                {['none', 'json', 'text', 'form'].map((type) => (
                  <label key={type} className={request.body.type === type ? 'selected' : ''}>
                    <input
                      type="radio"
                      checked={request.body.type === type}
                      onChange={() => onChange({ ...request, body: { ...request.body, type } })}
                    />
                    <span>{type.toUpperCase()}</span>
                  </label>
                ))}
              </div>
              {request.body.type === 'json' && (
                <button type="button" className="format-btn" onClick={formatJsonBody}>
                  Format
                </button>
              )}
            </div>
            {request.body.type !== 'none' ? (
              <textarea
                value={request.body.content}
                onChange={(e) => onChange({ ...request, body: { ...request.body, content: e.target.value } })}
                onKeyDown={handleUrlKeyDown}
                placeholder={
                  request.body.type === 'json'
                    ? '{\n  "name": "Tracebit"\n}'
                    : request.body.type === 'form'
                      ? 'key=value&another=123'
                      : 'Request body'
                }
              />
            ) : (
              <div className="empty-panel">No request body</div>
            )}
          </div>
        )}

        {tab === 'Auth' && (
          <div className="auth-panel">
            <div className="auth-field">
              <span>Type</span>
              <Dropdown
                value={request.auth?.type || 'none'}
                options={AUTH_OPTIONS}
                onChange={(type) => onChange({ ...request, auth: { type, in: 'header' } })}
                ariaLabel="Auth Type"
              />
            </div>

            {request.auth?.type === 'bearer' && (
              <label>
                <span>Token</span>
                <input
                  value={request.auth.token || ''}
                  placeholder="{{token}}"
                  onChange={(e) => onChange({ ...request, auth: { ...request.auth, token: e.target.value } })}
                />
              </label>
            )}

            {request.auth?.type === 'basic' && (
              <>
                <label>
                  <span>Username</span>
                  <input
                    value={request.auth.username || ''}
                    onChange={(e) => onChange({ ...request, auth: { ...request.auth, username: e.target.value } })}
                  />
                </label>
                <label>
                  <span>Password</span>
                  <input
                    type="password"
                    value={request.auth.password || ''}
                    onChange={(e) => onChange({ ...request, auth: { ...request.auth, password: e.target.value } })}
                  />
                </label>
              </>
            )}

            {request.auth?.type === 'apikey' && (
              <>
                <label>
                  <span>Key</span>
                  <input
                    value={request.auth.key || ''}
                    placeholder="X-API-Key"
                    onChange={(e) => onChange({ ...request, auth: { ...request.auth, key: e.target.value } })}
                  />
                </label>
                <label>
                  <span>Value</span>
                  <input
                    value={request.auth.value || ''}
                    placeholder="{{apiKey}}"
                    onChange={(e) => onChange({ ...request, auth: { ...request.auth, value: e.target.value } })}
                  />
                </label>
                <div className="auth-field">
                  <span>Location</span>
                  <Dropdown
                    value={request.auth.in || 'header'}
                    options={APIKEY_LOCATIONS}
                    onChange={(loc) => onChange({ ...request, auth: { ...request.auth, in: loc } })}
                    ariaLabel="API Key Location"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'Assertions' && (
          <div className="assertion-panel">
            {request.assertions.map((assertion, i) => (
              <div className="assertion-row" key={i}>
                <Dropdown
                  value={assertion.type}
                  options={ASSERTION_TYPES}
                  onChange={(nextType) => changeAssertionType(i, nextType)}
                  ariaLabel="Assertion Type"
                />

                {assertion.type === 'json_path_equals' && (
                  <div className="assertion-dual">
                    <input
                      value={assertion.path || ''}
                      placeholder="$.data.id"
                      onChange={(e) => updateAssertion(i, { path: e.target.value })}
                    />
                    <input
                      value={assertion.value ?? ''}
                      placeholder="Expected value"
                      onChange={(e) => updateAssertion(i, { value: e.target.value })}
                    />
                  </div>
                )}

                {assertion.type === 'header_equals' && (
                  <div className="assertion-dual">
                    <input
                      value={assertion.name || ''}
                      placeholder="Header name"
                      onChange={(e) => updateAssertion(i, { name: e.target.value })}
                    />
                    <input
                      value={assertion.value ?? ''}
                      placeholder="Expected value"
                      onChange={(e) => updateAssertion(i, { value: e.target.value })}
                    />
                  </div>
                )}

                {assertion.type === 'json_path_exists' && (
                  <input
                    value={assertion.path || ''}
                    placeholder="$.user.email"
                    onChange={(e) => updateAssertion(i, { path: e.target.value })}
                  />
                )}

                {(assertion.type === 'status_equals' ||
                  assertion.type === 'body_contains' ||
                  assertion.type === 'response_time_lt') && (
                  <input
                    value={assertion.value ?? ''}
                    placeholder={assertion.type === 'status_equals' ? '200' : 'Value'}
                    onChange={(e) => updateAssertion(i, { value: e.target.value })}
                  />
                )}

                <button
                  type="button"
                  className="icon-button"
                  onClick={() => removeAssertion(i)}
                  title="Remove"
                >
                  ×
                </button>
              </div>
            ))}
            <button type="button" className="add-row" onClick={addAssertion}>
              + Add assertion
            </button>
          </div>
        )}

        {tab === 'Scripts' && (
          <div className="scripts-editor">
            <div className="scripts-toolbar">
              <div className="body-type-radios">
                <button
                  type="button"
                  className={`pill-switch ${scriptStage === 'preRequest' ? 'selected' : ''}`}
                  onClick={() => setScriptStage('preRequest')}
                >
                  Pre-request
                </button>
                <button
                  type="button"
                  className={`pill-switch ${scriptStage === 'postResponse' ? 'selected' : ''}`}
                  onClick={() => setScriptStage('postResponse')}
                >
                  Post-response
                </button>
              </div>
              <div className="snippet-bar">
                {(scriptStage === 'preRequest' ? PRE_SNIPPETS : POST_SNIPPETS).map((snip) => (
                  <button
                    type="button"
                    key={snip.label}
                    className="snippet-chip"
                    onClick={() => {
                      const current = scripts[scriptStage] || ''
                      const nextCode = current.trim() ? `${current.trimEnd()}\n${snip.code}` : snip.code
                      onChange({
                        ...request,
                        scripts: { ...scripts, [scriptStage]: nextCode }
                      })
                    }}
                  >
                    + {snip.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={scripts[scriptStage] || ''}
              onChange={(e) =>
                onChange({
                  ...request,
                  scripts: { ...scripts, [scriptStage]: e.target.value }
                })
              }
              onKeyDown={handleUrlKeyDown}
              placeholder={
                scriptStage === 'preRequest'
                  ? "// Runs before the request is sent\npp.request.setHeader('X-Trace-Id', Date.now());"
                  : "// Runs after the response arrives\npp.test('Status is 200', () => pp.expect(pp.response.status).toBe(200));"
              }
            />
          </div>
        )}

        {tab === 'Settings' && (
          <div className="settings-panel">
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Request Timeout (ms)</strong>
                <small>Abort if upstream does not respond within this limit (500–30000 ms).</small>
              </div>
              <input
                type="number"
                className="setting-number-input"
                min={500}
                max={30000}
                step={500}
                value={settings.timeoutMs ?? 15000}
                onChange={(e) =>
                  onChange({
                    ...request,
                    settings: {
                      ...settings,
                      timeoutMs: Math.min(30000, Math.max(500, Number(e.target.value) || 500))
                    }
                  })
                }
              />
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <strong>Follow Redirects</strong>
                <small>Automatically follow HTTP 3xx responses (SSRF-checked per hop).</small>
              </div>
              <label className="switch-control">
                <input
                  type="checkbox"
                  checked={settings.followRedirects !== false}
                  onChange={(e) =>
                    onChange({
                      ...request,
                      settings: { ...settings, followRedirects: e.target.checked }
                    })
                  }
                />
                <span className="switch-track" />
              </label>
            </div>

            {settings.followRedirects !== false && (
              <div className="setting-row">
                <div className="setting-copy">
                  <strong>Max Redirects</strong>
                  <small>Maximum redirect hops allowed per request (capped at 5).</small>
                </div>
                <div className="setting-dropdown-wrap">
                  <Dropdown
                    value={settings.maxRedirects ?? 5}
                    options={REDIRECT_OPTIONS}
                    onChange={(val) =>
                      onChange({
                        ...request,
                        settings: { ...settings, maxRedirects: Number(val) }
                      })
                    }
                    align="right"
                    ariaLabel="Max Redirects"
                  />
                </div>
              </div>
            )}

            <div className="setting-row">
              <div className="setting-copy">
                <strong>Save to History</strong>
                <small>Record this request run in the sidebar History list.</small>
              </div>
              <label className="switch-control">
                <input
                  type="checkbox"
                  checked={settings.saveToHistory !== false}
                  onChange={(e) =>
                    onChange({
                      ...request,
                      settings: { ...settings, saveToHistory: e.target.checked }
                    })
                  }
                />
                <span className="switch-track" />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
