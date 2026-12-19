import { useEffect, useMemo, useState } from 'react'
import { FluidSheet } from './FluidSheet.jsx'
import { Dropdown } from './Dropdown.jsx'
import { api } from '../lib/api.js'

const INTERVAL_OPTIONS = [
  { value: 60, label: 'Every 1 min' },
  { value: 300, label: 'Every 5 min' },
  { value: 900, label: 'Every 15 min' },
  { value: 1800, label: 'Every 30 min' }
]

const MONITORABLE_METHODS = new Set(['GET', 'HEAD', 'POST'])

export function DetectSheet({
  open,
  onClose,
  mode = 'tester',
  onCollectionCreated,
  onMonitorsCreated
}) {
  const [url, setUrl] = useState('')
  const [scannedUrl, setScannedUrl] = useState('')
  const [job, setJob] = useState(null)
  const [polling, setPolling] = useState(false)
  const [error, setError] = useState('')

  const [selectedKeys, setSelectedKeys] = useState([])
  const [intervalSec, setIntervalSec] = useState(300)
  const [expectedStatus, setExpectedStatus] = useState(200)
  const [alertEmail, setAlertEmail] = useState('')
  const [creatingMonitors, setCreatingMonitors] = useState(false)

  const isMonitorMode = mode === 'monitors'

  const monitorCandidates = useMemo(() => {
    if (!isMonitorMode || !job || job.status !== 'ready') return []
    const eps = (job.endpoints || []).filter((ep) => MONITORABLE_METHODS.has(ep.method))
    const list = eps.map((ep, idx) => ({
      key: `${ep.method}-${ep.url || ep.path}-${idx}`,
      name: ep.summary || `${ep.method} ${ep.path}`,
      method: ep.method === 'POST' ? 'POST' : ep.method === 'HEAD' ? 'HEAD' : 'GET',
      url: ep.url || (scannedUrl ? new URL(ep.path, scannedUrl).toString() : ep.path),
      path: ep.path,
      source: ep.source,
      unverified: Boolean(ep.unverified)
    }))

    if (scannedUrl) {
      const normalizedRoot = scannedUrl.replace(/\/$/, '')
      const hasRoot = list.some((c) => c.url.replace(/\/$/, '') === normalizedRoot)
      if (!hasRoot) {
        let host = scannedUrl
        let path = '/'
        try {
          const u = new URL(scannedUrl)
          host = u.hostname
          path = u.pathname || '/'
        } catch {
          // ignore
        }
        list.unshift({
          key: `ROOT-${scannedUrl}`,
          name: `${host} (${path})`,
          method: 'GET',
          url: scannedUrl,
          path,
          source: 'target',
          unverified: false
        })
      }
    }
    return list
  }, [isMonitorMode, job, scannedUrl])

  useEffect(() => {
    if (!open || !polling || !job?.id) return
    let cancelled = false
    const timer = setInterval(async () => {
      try {
        const res = await api.getDetectJob(job.id)
        if (cancelled) return
        setJob(res)
        if (res.status === 'ready' || res.status === 'failed') {
          setPolling(false)
          if (res.status === 'ready') {
            if (!isMonitorMode && res.collectionId) {
              onCollectionCreated?.(res.collectionId)
            }
            if (isMonitorMode) {
              const eps = (res.endpoints || []).filter((ep) => ep.method === 'GET')
              if (eps.length > 0) {
                setSelectedKeys(
                  eps.slice(0, 10).map((ep, idx) => `${ep.method}-${ep.url || ep.path}-${idx}`)
                )
              } else if (scannedUrl) {
                setSelectedKeys([`ROOT-${scannedUrl}`])
              }
            }
          }
          if (res.status === 'failed') {
            setError(res.error || 'Detection failed.')
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPolling(false)
          setError(err.message)
        }
      }
    }, 650)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [open, polling, job?.id, isMonitorMode, scannedUrl, onCollectionCreated])

  async function handleStart(e) {
    e.preventDefault()
    const trimmed = url.trim()
    if (!trimmed) return
    setError('')
    setJob(null)
    setSelectedKeys([])
    setScannedUrl(trimmed)
    try {
      const started = await api.startDetect(trimmed, { createCollection: !isMonitorMode })
      setJob(started)
      setPolling(true)
    } catch (err) {
      setError(err.message)
    }
  }

  function toggleKey(key) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  async function handleCreateMonitors() {
    const chosen = monitorCandidates.filter((c) => selectedKeys.includes(c.key))
    if (chosen.length === 0) return
    setCreatingMonitors(true)
    setError('')
    const created = []
    try {
      for (const item of chosen) {
        const mon = await api.createMonitor({
          name: item.name.slice(0, 100),
          url: item.url,
          method: item.method,
          expectedStatus: Number(expectedStatus) || 200,
          intervalSec: Number(intervalSec) || 300,
          timeoutMs: 10000,
          alertEmail: alertEmail.trim(),
          publicStatus: false
        })
        created.push(mon)
      }
      await onMonitorsCreated?.(created)
      onClose()
    } catch (err) {
      if (created.length > 0) {
        await onMonitorsCreated?.(created)
      }
      setError(
        created.length > 0
          ? `Created ${created.length} monitor(s) before stopping: ${err.message}`
          : err.message
      )
    } finally {
      setCreatingMonitors(false)
    }
  }

  return (
    <FluidSheet
      open={open}
      onClose={onClose}
      title={isMonitorMode ? 'Auto-Detect Monitors' : 'Auto-Detect Endpoints'}
      subtitle={
        isMonitorMode
          ? 'Scan a URL to discover endpoints and add scheduled monitors in one step.'
            : 'Scan a URL to find endpoints in published API specs and client-side code. Server-only or undocumented APIs may not be discoverable.'
      }
    >
      <form className="detect-form" onSubmit={handleStart}>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://api.example.com"
          required
        />
        <button type="submit" className="btn-primary" disabled={polling || !url.trim()}>
          {polling ? 'Scanning…' : 'Scan Target'}
        </button>
      </form>

      {error && <div className="inline-error">{error}</div>}

      {job && (
        <div className="detect-status-card">
          <div className="detect-status-row">
            <span className={`status-dot ${job.status}`} />
            <strong>Status: {job.status}</strong>
            {job.endpoints?.length > 0 && (
              <span className="muted-meta">{job.endpoints.length} endpoints found</span>
            )}
          </div>

          {!isMonitorMode && job.status === 'ready' && job.endpoints?.length === 0 && (
            <p className="detect-empty">No endpoints were discovered. Some sites hide endpoints behind authentication or server-side code.</p>
          )}

          {!isMonitorMode && job.endpoints?.length > 0 && (
            <div className="detect-list">
              {job.endpoints.map((ep, idx) => (
                <div className="detect-row" key={`${ep.method}-${ep.path}-${idx}`}>
                  <span className={`method-badge ${ep.method.toLowerCase()}`}>{ep.method}</span>
                  <code className="detect-path">{ep.path}</code>
                  <span className="detect-tag">{ep.source}</span>
                  <span className="detect-tag">{ep.confidence}</span>
                  {ep.unverified && <span className="detect-tag warn">unverified</span>}
                </div>
              ))}
            </div>
          )}

          {!isMonitorMode && job.collectionId && (
            <div className="detect-cta-row">
              <span>Runnable GET collection added to your sidebar.</span>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Open in Workspace
              </button>
            </div>
          )}

          {isMonitorMode && job.status === 'ready' && monitorCandidates.length > 0 && (
            <>
              <div className="detect-select-bar">
                <span>
                  {selectedKeys.length} of {monitorCandidates.length} selected
                </span>
                <div className="detect-select-actions">
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => setSelectedKeys(monitorCandidates.map((c) => c.key))}
                  >
                    Select all
                  </button>
                  <button type="button" className="text-action" onClick={() => setSelectedKeys([])}>
                    Clear
                  </button>
                </div>
              </div>

              <div className="detect-list">
                {monitorCandidates.map((cand) => {
                  const checked = selectedKeys.includes(cand.key)
                  return (
                    <label className={`detect-row selectable ${checked ? 'is-checked' : ''}`} key={cand.key}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleKey(cand.key)}
                      />
                      <span className={`method-badge ${cand.method.toLowerCase()}`}>{cand.method}</span>
                      <code className="detect-path" title={cand.url}>
                        {cand.url}
                      </code>
                      <span className="detect-tag">{cand.source}</span>
                      {cand.unverified && <span className="detect-tag warn">unverified</span>}
                    </label>
                  )
                })}
              </div>

              <div className="detect-monitor-opts">
                <div className="field-group">
                  <label>Interval</label>
                  <Dropdown
                    value={intervalSec}
                    options={INTERVAL_OPTIONS}
                    onChange={(v) => setIntervalSec(Number(v))}
                    ariaLabel="Monitor interval"
                  />
                </div>
                <div className="field-group">
                  <label>Expected Status</label>
                  <input
                    type="number"
                    min={100}
                    max={599}
                    value={expectedStatus}
                    onChange={(e) => setExpectedStatus(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label>Alert Email (optional)</label>
                  <input
                    type="email"
                    value={alertEmail}
                    onChange={(e) => setAlertEmail(e.target.value)}
                    placeholder="ops@example.com"
                  />
                </div>
              </div>

              <div className="detect-cta-row">
                <span>SSRF-protected checks start immediately.</span>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={creatingMonitors || selectedKeys.length === 0}
                  onClick={handleCreateMonitors}
                >
                  {creatingMonitors
                    ? 'Creating…'
                    : `Create ${selectedKeys.length} Monitor${selectedKeys.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </FluidSheet>
  )
}
