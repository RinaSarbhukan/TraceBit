import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import './landing.css'

export function LandingPage({ initialError = '', theme = 'light', onToggleTheme, onAuthenticated }) {
  const [authMode, setAuthMode] = useState(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [authError, setAuthError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    document.title = `Tracebit | ${authMode === null ? 'Home' : authMode === 'login' ? 'Sign in' : 'Create account'}`
  }, [authMode])

  function openAuth(mode) {
    setAuthMode(mode)
    setAuthError('')
    setPasswordVisible(false)
  }

  async function submitAuth(event) {
    event.preventDefault()
    setSubmitting(true)
    setAuthError('')
    try {
      const authenticate = authMode === 'login' ? api.login : api.register
      onAuthenticated(await authenticate({ email, password }))
    } catch (error) {
      setAuthError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="tb-page-root">
      <header className="tb-header">
        <div className="tb-nav">
          <a className="tb-brand" href="/" aria-label="Tracebit home">
            <img src="/tracebit-mark.svg" alt="" />
            <span>Tracebit</span>
          </a>
          <nav className="tb-nav-actions" aria-label="Account">
            <button
              type="button"
              className="tb-icon-btn"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="10" cy="10" r="3.25" />
                  <path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M16 4l-1.4 1.4M5.4 14.6 4 16" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M16.8 12.7A7 7 0 0 1 7.3 3.2 7 7 0 1 0 16.8 12.7Z" />
                </svg>
              )}
            </button>
            {authMode === null ? (
              <>
                <button type="button" className="tb-text-btn" onClick={() => openAuth('login')}>
                  Sign in
                </button>
                <button type="button" className="tb-btn tb-btn-small" onClick={() => openAuth('register')}>
                  Get started
                </button>
              </>
            ) : (
              <button type="button" className="tb-text-btn" onClick={() => openAuth(null)}>
                Back to home
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="tb-main">
        {authMode === null ? (
          <section className="tb-hero">
          <div className="tb-container tb-hero-layout">
            <div className="tb-hero-copy">
              <div className="tb-eyebrow">
                <span className="tb-status-dot" />
                API reliability workspace
              </div>
              <h1>Know when your APIs need attention.</h1>
              <p className="tb-hero-lead">
                Test requests, validate responses, and monitor critical endpoints from one quiet workspace.
              </p>
              <div className="tb-hero-cta">
                <button type="button" className="tb-btn tb-btn-lg" onClick={() => openAuth('register')}>
                  Create account
                </button>
                <button type="button" className="tb-text-btn" onClick={() => openAuth('login')}>
                  Sign in
                </button>
              </div>
            </div>

            <div className="tb-preview" aria-label="Tracebit monitor preview">
              <div className="tb-preview-topbar">
                <div className="tb-window-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <span>Production</span>
                <div className="tb-live-state">
                  <span />
                  Live
                </div>
              </div>

              <div className="tb-preview-body">
                <div className="tb-preview-heading">
                  <div>
                    <span>Endpoint</span>
                    <strong>Payments API</strong>
                  </div>
                  <div className="tb-health-badge">
                    <span />
                    Operational
                  </div>
                </div>

                <div className="tb-request-row">
                  <span className="tb-method">GET</span>
                  <code>/v1/payments/health</code>
                  <span className="tb-response-status">200 OK</span>
                </div>

                <div className="tb-chart">
                  <div className="tb-chart-head">
                    <div>
                      <span>Response time</span>
                      <strong>124 ms</strong>
                    </div>
                    <span className="tb-chart-range">Last 24 hours</span>
                  </div>
                  <svg viewBox="0 0 520 150" role="img" aria-label="Healthy response time chart">
                    <defs>
                      <linearGradient id="tbChartFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ffb800" stopOpacity=".24" />
                        <stop offset="100%" stopColor="#ffb800" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path className="tb-chart-grid" d="M0 30H520M0 75H520M0 120H520" />
                    <path className="tb-chart-area" d="M0 103C38 99 52 91 86 94C124 98 137 64 174 68C213 73 226 88 260 82C297 75 311 43 348 51C384 59 397 66 434 59C469 52 488 64 520 48V150H0Z" />
                    <path className="tb-chart-line" d="M0 103C38 99 52 91 86 94C124 98 137 64 174 68C213 73 226 88 260 82C297 75 311 43 348 51C384 59 397 66 434 59C469 52 488 64 520 48" />
                    <circle className="tb-chart-point" cx="520" cy="48" r="5" />
                  </svg>
                </div>

                <div className="tb-preview-stats">
                  <div>
                    <span>Uptime</span>
                    <strong>99.99%</strong>
                  </div>
                  <div>
                    <span>P95 latency</span>
                    <strong>186 ms</strong>
                  </div>
                  <div>
                    <span>Checks</span>
                    <strong>1,284</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </section>
        ) : (
          <section className="tb-auth-page">
            <form className="tb-auth-form" onSubmit={submitAuth}>
              <div className="tb-auth-heading">
                <h1>{authMode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
                <p>
                  {authMode === 'login'
                    ? 'Sign in to continue to your Tracebit workspace.'
                    : 'Get started with your Tracebit workspace.'}
                </p>
              </div>
              <label>
                Email
                <input
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <label htmlFor="auth-password">
                Password
              </label>
              <div className="tb-password-field">
                <input
                  id="auth-password"
                  type={passwordVisible ? 'text' : 'password'}
                  autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="tb-password-toggle"
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={passwordVisible}
                  aria-controls="auth-password"
                  onClick={() => setPasswordVisible((visible) => !visible)}
                >
                  {passwordVisible ? 'Hide' : 'Show'}
                </button>
              </div>
              {(authError || initialError) && (
                <div className="tb-alert" role="alert">{authError || initialError}</div>
              )}
              <button type="submit" className="tb-btn tb-btn-lg" disabled={submitting}>
                {submitting ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account'}
              </button>
              <p className="tb-auth-switch-copy">
                {authMode === 'login' ? 'New to Tracebit?' : 'Already have an account?'}
                <button
                  type="button"
                  className="tb-text-btn tb-auth-switch"
                  onClick={() => openAuth(authMode === 'login' ? 'register' : 'login')}
                >
                  {authMode === 'login' ? 'Create account' : 'Sign in'}
                </button>
              </p>
            </form>
          </section>
        )}
      </main>
    </div>
  )
}
