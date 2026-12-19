import { useState } from 'react'
import { FluidSheet } from './FluidSheet.jsx'
import { Dropdown } from './Dropdown.jsx'
import { api } from '../lib/api.js'

const METHOD_OPTIONS = [
  { value: 'GET', label: 'GET' },
  { value: 'HEAD', label: 'HEAD' },
  { value: 'POST', label: 'POST' }
]

const INTERVAL_OPTIONS = [
  { value: 60, label: 'Every 1 min' },
  { value: 300, label: 'Every 5 min' },
  { value: 900, label: 'Every 15 min' },
  { value: 1800, label: 'Every 30 min' },
  { value: 3600, label: 'Every 1 hour' }
]

export function MonitorFormSheet(props) {
  const { open, editingMonitor, initialValues } = props
  const formKey = open
    ? editingMonitor
      ? `edit-${editingMonitor.id}`
      : `new-${initialValues?.url || ''}`
    : 'closed'

  return <MonitorFormSheetContent key={formKey} {...props} />
}

function MonitorFormSheetContent({ open, onClose, editingMonitor, initialValues, onSaved }) {
  const values = editingMonitor || initialValues || {}
  const [name, setName] = useState(values.name || '')
  const [url, setUrl] = useState(values.url || '')
  const [method, setMethod] = useState(values.method || 'GET')
  const [expectedStatus, setExpectedStatus] = useState(values.expectedStatus ?? 200)
  const [intervalSec, setIntervalSec] = useState(values.intervalSec ?? 300)
  const [timeoutMs, setTimeoutMs] = useState(values.timeoutMs ?? 10000)
  const [alertEmail, setAlertEmail] = useState(values.alertEmail || '')
  const [publicStatus, setPublicStatus] = useState(Boolean(values.publicStatus))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const payload = {
        name: name.trim(),
        url: url.trim(),
        method,
        expectedStatus: Number(expectedStatus) || 200,
        intervalSec: Number(intervalSec) || 300,
        timeoutMs: Number(timeoutMs) || 10000,
        alertEmail: alertEmail.trim(),
        publicStatus
      }
      const saved = editingMonitor
        ? await api.updateMonitor(editingMonitor.id, payload)
        : await api.createMonitor(payload)
      await onSaved(saved)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <FluidSheet
      open={open}
      onClose={onClose}
      title={editingMonitor ? 'Edit Monitor' : 'New Endpoint Monitor'}
      subtitle="Monitors run on schedule and alert after 3 consecutive failures."
    >
      <form className="monitor-form" onSubmit={handleSubmit}>
        <div className="monitor-form-grid">
          <div className="field-group">
            <label>Monitor Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Users API Health"
              required
            />
          </div>

          <div className="field-group">
            <label>Alert Email (optional)</label>
            <input
              type="email"
              value={alertEmail}
              onChange={(e) => setAlertEmail(e.target.value)}
              placeholder="alerts@example.com"
            />
          </div>
        </div>

        <div className="field-group">
          <label>Endpoint URL</label>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://api.example.com/health"
            required
          />
        </div>

        <div className="monitor-form-grid four">
          <div className="field-group">
            <label>Method</label>
            <Dropdown value={method} options={METHOD_OPTIONS} onChange={setMethod} ariaLabel="Method" />
          </div>
          <div className="field-group">
            <label>Interval</label>
            <Dropdown
              value={intervalSec}
              options={INTERVAL_OPTIONS}
              onChange={(v) => setIntervalSec(Number(v))}
              ariaLabel="Check interval"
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
            <label>Timeout (ms)</label>
            <input
              type="number"
              min={500}
              max={30000}
              step={500}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(e.target.value)}
            />
          </div>
        </div>

        <label className="public-toggle-row">
          <input
            type="checkbox"
            checked={publicStatus}
            onChange={(e) => setPublicStatus(e.target.checked)}
          />
          <span>Show on public status page</span>
        </label>

        {error && <div className="inline-error">{error}</div>}

        <div className="sheet-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving || !name.trim() || !url.trim()}>
            {saving ? 'Saving…' : editingMonitor ? 'Save Changes' : 'Create Monitor'}
          </button>
        </div>
      </form>
    </FluidSheet>
  )
}
