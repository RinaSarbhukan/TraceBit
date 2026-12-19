import { useRef, useState } from 'react'
import { useTabIndicator } from '../lib/spring.js'
import { api } from '../lib/api.js'

const BASE_RESPONSE_TABS = ['Pretty', 'Raw', 'Headers']
const AI_BODY_LIMIT = 12_000

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function ResponseViewer({ response, error, elapsed, responseTab, onTabChange, loading }) {
  const [copied, setCopied] = useState(false)
  const [aiResult, setAiResult] = useState({ response: null, loading: false, explanation: '', error: '' })
  const tabBarRef = useRef(null)
  const assertionResults = response?.assertionResults || []
  const scriptTests = response?.scriptTests || []
  const totalChecks = assertionResults.length + scriptTests.length
  const passedChecks =
    assertionResults.filter((r) => r.passed).length + scriptTests.filter((t) => t.passed).length
  const scriptLogs = response?.scriptLogs || []
  const hasConsole = scriptLogs.length > 0 || Boolean(response?.scriptError)

  const visibleTabs = [
    ...BASE_RESPONSE_TABS,
    ...(totalChecks > 0 ? ['Assertions'] : []),
    ...(hasConsole ? ['Console'] : [])
  ]
  const activeTab = visibleTabs.includes(responseTab) ? responseTab : 'Pretty'
  const indicator = useTabIndicator(tabBarRef, activeTab, [Boolean(response), totalChecks, hasConsole])
  const aiLoading = aiResult.response === response && aiResult.loading
  const aiExplanation = aiResult.response === response ? aiResult.explanation : ''
  const aiError = aiResult.response === response ? aiResult.error : ''

  const prettyBody = (() => {
    if (!response?.body) return ''
    if (response.bodyEncoding === 'base64') return '[Binary payload — base64 encoded]'
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2)
    } catch {
      return response.body
    }
  })()

  function statusTone(status) {
    if (status >= 200 && status < 300) return 'ok'
    if (status >= 300 && status < 400) return 'info'
    if (status >= 400 && status < 500) return 'warn'
    return 'err'
  }

  async function copyBody() {
    if (!response?.body) return
    await navigator.clipboard?.writeText(responseTab === 'Pretty' ? prettyBody : response.body)
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  async function explainWithAi() {
    if (!response || aiLoading) return
    const body = response.body || ''
    const responseAtRequest = response
    setAiResult({ response: responseAtRequest, loading: true, explanation: '', error: '' })
    try {
      const result = await api.explainResponse({
        status: response.status,
        statusText: response.statusText || '',
        contentType: response.headers?.['content-type'] || '',
        body: body.slice(0, AI_BODY_LIMIT),
        bodyEncoding: response.bodyEncoding || 'utf8',
        bodyTruncated: Boolean(response.truncated) || body.length > AI_BODY_LIMIT
      })
      setAiResult({ response: responseAtRequest, loading: false, explanation: result.explanation, error: '' })
    } catch (err) {
      setAiResult({ response: responseAtRequest, loading: false, explanation: '', error: err.message })
    }
  }

  return (
    <div className="response-section">
      <div className="response-header">
        <div className="response-tabs" ref={tabBarRef}>
          <span className="response-title">Response</span>
          {response && (
            <>
              {indicator.ready && (
                <div
                  className="tab-spring-indicator"
                  style={{
                    transform: `translate3d(${indicator.x}px, 0, 0)`,
                    width: `${indicator.width}px`
                  }}
                />
              )}
              {visibleTabs.map((name) => (
                <button
                  type="button"
                  key={name}
                  data-tab-key={name}
                  className={activeTab === name ? 'active' : ''}
                  onClick={() => onTabChange(name)}
                >
                  <span>{name}</span>
                  {name === 'Assertions' && totalChecks > 0 && (
                    <span className={`count ${passedChecks === totalChecks ? 'pass' : 'fail'}`}>
                      {passedChecks}/{totalChecks}
                    </span>
                  )}
                  {name === 'Console' && scriptLogs.length > 0 && (
                    <span className="count">{scriptLogs.length}</span>
                  )}
                </button>
              ))}
            </>
          )}
        </div>

        {response && (
          <div className="response-meta">
            {response.truncated && <span className="truncated-pill">Truncated</span>}
            <span className={`status-pill ${statusTone(response.status)}`}>
              ● {response.status} {response.statusText}
            </span>
            <span className="tabular-metric">{elapsed ?? response.timing?.totalMs} ms</span>
            <span className="tabular-metric">{formatBytes(response.sizeBytes)}</span>
            <button type="button" className="copy-btn ai-explain-btn" onClick={explainWithAi} disabled={aiLoading}>
              {aiLoading ? 'Explaining…' : 'Explain with AI'}
            </button>
            <button type="button" className="copy-btn" onClick={copyBody}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>

      {loading && (
        <div className="response-empty">
          <div className="sunrise-pulse" />
          <strong>Sending request…</strong>
        </div>
      )}

      {!loading && !response && !error && (
        <div className="response-empty">
          <div className="empty-icon">⌁</div>
          <strong>Ready to send</strong>
          <span>Enter a URL and press Send</span>
        </div>
      )}

      {!loading && error && (
        <div className="error-state">
          <span className="error-code-badge">{error.code || 'ERROR'}</span>
          <strong>Request failed</strong>
          <span>{error.message}</span>
        </div>
      )}

      {!loading && response && (
        <div className="response-content">
          <div className="ai-privacy-note">
            AI explanations send the response status, content type, and body to Groq. Common secrets and email addresses are redacted first.
          </div>
          {(aiLoading || aiError || aiExplanation) && (
            <section className="ai-explanation" aria-live="polite">
              <div className="ai-explanation-heading">
                <strong>AI response explanation</strong>
                {aiExplanation && (
                  <button type="button" className="copy-btn" onClick={() => setAiResult({ response, loading: false, explanation: '', error: '' })}>
                    Dismiss
                  </button>
                )}
              </div>
              {aiLoading && <p className="ai-explanation-status">Analyzing response…</p>}
              {aiError && <p className="ai-explanation-error" role="alert">{aiError}</p>}
              {aiExplanation && <pre>{aiExplanation}</pre>}
            </section>
          )}
          {activeTab === 'Pretty' && (
            response.bodyEncoding === 'base64' ? (
              <div className="binary-notice">
                <strong>Binary Response ({response.headers?.['content-type'] || 'application/octet-stream'})</strong>
                <p>Size: {formatBytes(response.sizeBytes)}</p>
              </div>
            ) : (
              <pre>{prettyBody || '(Empty body)'}</pre>
            )
          )}

          {activeTab === 'Raw' && <pre>{response.body || '(Empty body)'}</pre>}

          {activeTab === 'Headers' && (
            <div className="headers-table-wrap">
              <table className="headers-table">
                <thead>
                  <tr>
                    <th>Header</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(response.headers || {}).map(([k, v]) => (
                    <tr key={k}>
                      <td className="header-key">{k}</td>
                      <td className="header-val">{Array.isArray(v) ? v.join(', ') : String(v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'Assertions' && (
            <div className="assertions-detail-list">
              {totalChecks === 0 ? (
                <div className="empty-panel">No assertions configured</div>
              ) : (
                <>
                  {assertionResults.map((res, i) => (
                    <div key={`a-${i}`} className={`assertion-detail-row ${res.passed ? 'passed' : 'failed'}`}>
                      <span className="assertion-badge">{res.passed ? '✓' : '✕'}</span>
                      <div className="assertion-info">
                        <strong>{res.type.replaceAll('_', ' ')}</strong>
                        <small>
                          Expected <code>{JSON.stringify(res.expected)}</code> · Actual{' '}
                          <code>{res.actual === undefined ? 'undefined' : JSON.stringify(res.actual)}</code>
                        </small>
                      </div>
                    </div>
                  ))}
                  {scriptTests.map((t, i) => (
                    <div key={`s-${i}`} className={`assertion-detail-row ${t.passed ? 'passed' : 'failed'}`}>
                      <span className="assertion-badge">{t.passed ? '✓' : '✕'}</span>
                      <div className="assertion-info">
                        <strong>{t.name}</strong>
                        <small>{t.passed ? 'Script test passed' : t.error}</small>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {activeTab === 'Console' && (
            <div className="console-logs-list">
              {response.scriptError && (
                <div className="console-log-row level-error">
                  <span className="console-level">ERR</span>
                  <span>{response.scriptError}</span>
                </div>
              )}
              {scriptLogs.map((entry, i) => (
                <div key={i} className={`console-log-row level-${entry.level}`}>
                  <span className="console-level">{entry.level.toUpperCase()}</span>
                  <span>{entry.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
