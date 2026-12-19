import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.js'

const RANGES = ['24h', '7d', '30d']

function LatencyChart({ results }) {
  const chronological = [...results].reverse().slice(-32)
  if (chronological.length === 0) {
    return <div className="chart-empty">Run a check to see latency history.</div>
  }
  const maxLat = Math.max(50, ...chronological.map((r) => r.latencyMs || 0))
  return (
    <div className="latency-chart" role="img" aria-label="Recent check latency chart">
      <div className="latency-bars">
        {chronological.map((r) => {
          const pct = Math.max(8, Math.round(((r.latencyMs || 1) / maxLat) * 100))
          return (
            <div
              key={r.id}
              className={`latency-bar-wrap ${r.ok ? 'ok' : 'fail'}`}
              title={`${r.ok ? 'OK' : 'FAIL'} · ${r.statusCode ?? 'ERR'} · ${r.latencyMs} ms · ${new Date(r.checkedAt).toLocaleTimeString()}`}
            >
              <div className="latency-bar" style={{ height: `${pct}%` }} />
            </div>
          )
        })}
      </div>
      <div className="chart-axis">
        <span>Oldest</span>
        <span>Max {maxLat} ms</span>
        <span>Latest</span>
      </div>
    </div>
  )
}

export function MonitorsDashboard({
  monitor,
  onMonitorUpdated,
  onEditMonitor,
  onDeleteMonitor,
  onCreateMonitor,
  onOpenDetect
}) {
  const [range, setRange] = useState('24h')
  const [stats, setStats] = useState(null)
  const [results, setResults] = useState([])
  const [incidents, setIncidents] = useState([])
  const [checking, setChecking] = useState(false)

  const monitorId = monitor?.id

  const fetchDetails = useCallback(async (id, selectedRange) => {
    const [s, r, inc] = await Promise.all([
      api.getMonitorStats(id, selectedRange),
      api.getMonitorResults(id, 40),
      api.getMonitorIncidents(id, 20)
    ])
    setStats(s)
    setResults(r.items || [])
    setIncidents(inc.items || [])
  }, [])

  useEffect(() => {
    if (!monitorId) return
    let active = true
    async function poll() {
      try {
        const [s, r, inc] = await Promise.all([
          api.getMonitorStats(monitorId, range),
          api.getMonitorResults(monitorId, 40),
          api.getMonitorIncidents(monitorId, 20)
        ])
        if (!active) return
        setStats(s)
        setResults(r.items || [])
        setIncidents(inc.items || [])
        await onMonitorUpdated()
      } catch {
        // ignore transient errors
      }
    }
    poll()
    const timer = setInterval(poll, 10000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [monitorId, range, onMonitorUpdated])

  async function handleCheckNow() {
    if (!monitorId) return
    setChecking(true)
    try {
      await api.checkMonitorNow(monitorId)
      await onMonitorUpdated()
      await fetchDetails(monitorId, range)
    } finally {
      setChecking(false)
    }
  }

  async function handleTogglePause() {
    if (!monitor) return
    if (monitor.active) await api.pauseMonitor(monitor.id)
    else await api.resumeMonitor(monitor.id)
    await onMonitorUpdated()
  }

  if (!monitor) {
    return (
      <div className="monitors-empty-stage">
        <div className="monitors-empty-card">
          <div className="empty-icon">◉</div>
          <h2>Endpoint Monitoring</h2>
          <p>Create scheduled checks for any public URL to track uptime, p95 latency, and incidents.</p>
          <div className="monitors-empty-actions">
            <button type="button" className="btn-secondary" onClick={onOpenDetect}>
              Auto-Detect URL
            </button>
            <button type="button" className="btn-primary" onClick={onCreateMonitor}>
              + New Monitor
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="monitors-dashboard">
      <div className="monitor-hero">
        <div className="monitor-hero-title">
          <div className="monitor-badges">
            <span className={`mon-status-pill ${monitor.active ? monitor.status : 'paused'}`}>
              ● {monitor.active ? monitor.status.toUpperCase() : 'PAUSED'}
            </span>
            <span className="method-badge">{monitor.method}</span>
            <span className="mon-interval-tag">Every {monitor.intervalSec}s</span>
            {stats?.anomaly?.detected && (
              <span className="anomaly-pill">
                Latency Drift ({stats.anomaly.latestMs} ms vs {stats.anomaly.baselineMs} ms avg)
              </span>
            )}
          </div>
          <h1>{monitor.name}</h1>
          <code className="monitor-url">{monitor.url}</code>
        </div>

        <div className="monitor-hero-actions">
          <button type="button" className="btn-primary" onClick={handleCheckNow} disabled={checking}>
            {checking ? 'Checking…' : 'Check Now'}
          </button>
          <button type="button" className="btn-secondary" onClick={handleTogglePause}>
            {monitor.active ? 'Pause' : 'Resume'}
          </button>
          <button type="button" className="btn-secondary" onClick={() => onEditMonitor(monitor)}>
            Edit
          </button>
          <button type="button" className="btn-danger" onClick={() => onDeleteMonitor(monitor.id)}>
            Delete
          </button>
        </div>
      </div>

      <div className="stats-toolbar">
        <span className="stats-heading">Performance</span>
        <div className="range-pills">
          {RANGES.map((r) => (
            <button
              type="button"
              key={r}
              className={`pill-switch ${range === r ? 'selected' : ''}`}
              onClick={() => setRange(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <span>Uptime ({range})</span>
          <strong>{stats ? `${stats.uptimePct}%` : '—'}</strong>
        </div>
        <div className="stat-card">
          <span>Avg Latency</span>
          <strong>{stats ? `${stats.avgLatencyMs} ms` : '—'}</strong>
        </div>
        <div className="stat-card">
          <span>P95 Latency</span>
          <strong>{stats ? `${stats.p95LatencyMs} ms` : '—'}</strong>
        </div>
        <div className="stat-card">
          <span>Checks / Fails</span>
          <strong>{stats ? `${stats.checks} / ${stats.failures}` : '—'}</strong>
        </div>
      </div>

      <div className="monitor-panel-card">
        <div className="panel-card-head">
          <strong>Latency Trend</strong>
          <small>Last {Math.min(32, results.length)} checks</small>
        </div>
        <LatencyChart results={results} />
      </div>

      <div className="monitor-split-lists">
        <div className="monitor-panel-card">
          <div className="panel-card-head">
            <strong>Recent Checks</strong>
            <small>{results.length}</small>
          </div>
          {results.length === 0 ? (
            <div className="empty-panel">No checks yet.</div>
          ) : (
            <div className="checks-list">
              {results.slice(0, 15).map((r) => (
                <div className="check-row" key={r.id}>
                  <span className={`check-dot ${r.ok ? 'ok' : 'err'}`} />
                  <span className="check-code">{r.statusCode ?? 'ERR'}</span>
                  <span className="check-msg">{r.error || 'Healthy'}</span>
                  <span className="check-lat">{r.latencyMs} ms</span>
                  <span className="check-time">{new Date(r.checkedAt).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="monitor-panel-card">
          <div className="panel-card-head">
            <strong>Incidents</strong>
            <small>{incidents.length}</small>
          </div>
          {incidents.length === 0 ? (
            <div className="empty-panel">No incidents recorded.</div>
          ) : (
            <div className="checks-list">
              {incidents.map((inc) => (
                <div className="incident-row" key={inc.id}>
                  <span className={`inc-badge ${inc.isOpen ? 'open' : 'resolved'}`}>
                    {inc.isOpen ? 'OPEN' : 'RESOLVED'}
                  </span>
                  <div className="inc-copy">
                    <strong>{inc.lastError || 'Down'}</strong>
                    <small>
                      Started {new Date(inc.startedAt).toLocaleString()}
                      {inc.resolvedAt ? ` · Resolved ${new Date(inc.resolvedAt).toLocaleString()}` : ''}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
