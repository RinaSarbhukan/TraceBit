import { useEffect, useState } from 'react'
import { FluidSheet } from './FluidSheet.jsx'
import { api } from '../lib/api.js'

export function PublicStatusSheet({ open, onClose }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let active = true
    async function load() {
      setLoading(true)
      try {
        const res = await api.getPublicStatus()
        if (active) setItems(res.items || [])
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [open])

  return (
    <FluidSheet
      open={open}
      onClose={onClose}
      title="Public Status Page"
      subtitle="Live preview of /api/status for monitors opted in to public visibility."
    >
      {loading && <div className="empty-panel">Loading public status…</div>}
      {!loading && items.length === 0 && (
        <div className="empty-panel">
          No monitors are marked as public yet. Enable "Show on public status page" on any monitor.
        </div>
      )}
      {!loading && items.length > 0 && (
        <div className="public-status-list">
          {items.map((item) => (
            <div className="public-status-row" key={item.id}>
              <div className="public-status-left">
                <span className={`mon-dot ${item.status}`} />
                <div>
                  <strong>{item.name}</strong>
                  <small>
                    {item.lastCheckedAt
                      ? `Checked ${new Date(item.lastCheckedAt).toLocaleTimeString()}`
                      : 'Not checked yet'}
                  </small>
                </div>
              </div>
              <div className="public-status-right">
                <span className="tabular-metric">{item.uptimePct}% uptime</span>
                <span className="tabular-metric">
                  {item.lastLatencyMs != null ? `${item.lastLatencyMs} ms` : '—'}
                </span>
                <span className={`mon-status-pill ${item.status}`}>{item.status.toUpperCase()}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </FluidSheet>
  )
}
