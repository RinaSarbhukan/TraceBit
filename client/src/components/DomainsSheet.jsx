import { useState } from 'react'
import { FluidSheet } from './FluidSheet.jsx'
import { api } from '../lib/api.js'

export function DomainsSheet({ open, onClose, domains, onDomainsChanged }) {
  const [domainInput, setDomainInput] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [adding, setAdding] = useState(false)
  const [feedback, setFeedback] = useState(null)

  async function handleAdd(e) {
    e.preventDefault()
    if (!domainInput.trim()) return
    setAdding(true)
    setFeedback(null)
    try {
      await api.createDomain(domainInput.trim())
      setDomainInput('')
      await onDomainsChanged()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setAdding(false)
    }
  }

  async function handleVerify(id) {
    setBusyId(id)
    setFeedback(null)
    try {
      const res = await api.verifyDomain(id)
      await onDomainsChanged()
      if (res.status === 'verified') {
        setFeedback({ type: 'ok', text: `Verified via ${res.method.toUpperCase()}.` })
      } else {
        setFeedback({ type: 'error', text: res.reason || 'Verification record not found yet.' })
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(id) {
    setBusyId(id)
    setFeedback(null)
    try {
      await api.deleteDomain(id)
      await onDomainsChanged()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <FluidSheet
      open={open}
      onClose={onClose}
      title="Verified Domains"
      subtitle="Verify domain ownership via DNS TXT or /.well-known/tracebit.txt before monitoring."
    >
      <form className="detect-form" onSubmit={handleAdd}>
        <input
          value={domainInput}
          onChange={(e) => setDomainInput(e.target.value)}
          placeholder="api.example.com"
          required
        />
        <button type="submit" className="btn-primary" disabled={adding || !domainInput.trim()}>
          {adding ? 'Adding…' : 'Add Domain'}
        </button>
      </form>

      {feedback && (
        <div className={feedback.type === 'error' ? 'inline-error' : 'inline-ok'}>
          {feedback.text}
        </div>
      )}

      <div className="domains-list">
        {domains.length === 0 ? (
          <div className="empty-panel">No domains added yet.</div>
        ) : (
          domains.map((dom) => (
            <div className="domain-card" key={dom.id}>
              <div className="domain-card-head">
                <div className="domain-title-wrap">
                  <span className={`status-dot ${dom.status === 'verified' ? 'ready' : ''}`} />
                  <strong>{dom.domain}</strong>
                  <span className={`detect-tag ${dom.status === 'verified' ? 'ok' : ''}`}>
                    {dom.status}
                  </span>
                </div>
                <div className="domain-card-actions">
                  {dom.status !== 'verified' && (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => handleVerify(dom.id)}
                      disabled={busyId === dom.id}
                    >
                      {busyId === dom.id ? 'Checking…' : 'Verify'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    onClick={() => handleDelete(dom.id)}
                    disabled={busyId === dom.id}
                  >
                    Remove
                  </button>
                </div>
              </div>

              {dom.status !== 'verified' && (
                <div className="domain-instructions">
                  <div>
                    <span>DNS TXT Host</span>
                    <code>{dom.txtHost}</code>
                  </div>
                  <div>
                    <span>Value</span>
                    <code>{dom.txtValue}</code>
                  </div>
                  <div>
                    <span>Or Host File</span>
                    <code>https://{dom.domain}{dom.wellKnownPath}</code>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </FluidSheet>
  )
}
