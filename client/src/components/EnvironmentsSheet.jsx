import { useState } from 'react'
import { FluidSheet } from './FluidSheet.jsx'
import { api } from '../lib/api.js'

export function EnvironmentsSheet({
  open,
  onClose,
  environments,
  activeEnvId,
  onSelectEnv,
  onEnvironmentsChanged
}) {
  const [prevOpen, setPrevOpen] = useState(open)
  const [selectedId, setSelectedId] = useState(activeEnvId || null)
  const [name, setName] = useState('')
  const [variables, setVariables] = useState([{ key: 'baseUrl', value: 'https://jsonplaceholder.typicode.com', secret: false }])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      const target = environments.find((e) => e.id === (selectedId || activeEnvId)) || environments[0]
      if (target) {
        setSelectedId(target.id)
        setName(target.name)
        setVariables(
          target.variables.length
            ? target.variables.map((v) => ({ ...v }))
            : [{ key: '', value: '', secret: false }]
        )
      } else {
        setSelectedId(null)
        setName('')
        setVariables([{ key: 'baseUrl', value: '', secret: false }])
      }
      setError('')
    }
  }

  function startNew() {
    setSelectedId('__new__')
    setName('Staging')
    setVariables([
      { key: 'baseUrl', value: 'https://api.example.com', secret: false },
      { key: 'token', value: '', secret: true }
    ])
    setError('')
  }

  function pickEnv(env) {
    setSelectedId(env.id)
    setName(env.name)
    setVariables(env.variables.length ? env.variables.map((v) => ({ ...v })) : [{ key: '', value: '', secret: false }])
    setError('')
  }

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const cleaned = variables.filter((v) => v.key.trim() !== '')
      let saved
      if (!selectedId || selectedId === '__new__') {
        saved = await api.createEnvironment({ name: name.trim(), variables: cleaned })
      } else {
        saved = await api.updateEnvironment(selectedId, { name: name.trim(), variables: cleaned })
      }
      await onEnvironmentsChanged()
      setSelectedId(saved.id)
      onSelectEnv(saved.id)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id) {
    setSaving(true)
    setError('')
    try {
      await api.deleteEnvironment(id)
      if (activeEnvId === id) onSelectEnv(null)
      setSelectedId(null)
      await onEnvironmentsChanged()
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
      title="Environments"
      subtitle="Manage {{variables}} for your requests. Secret values are encrypted and masked."
    >
      <div className="env-layout">
        <div className="env-list">
          <button type="button" className="btn-secondary full" onClick={startNew}>
            + New Environment
          </button>
          <button
            type="button"
            className={`env-item ${!activeEnvId ? 'is-active-badge' : ''}`}
            onClick={() => onSelectEnv(null)}
          >
            <span>No Environment</span>
            {!activeEnvId && <span className="pill-yellow">Active</span>}
          </button>
          {environments.map((env) => (
            <div key={env.id} className={`env-item-row ${selectedId === env.id ? 'selected' : ''}`}>
              <button type="button" className="env-item-btn" onClick={() => pickEnv(env)}>
                <strong>{env.name}</strong>
                <small>{env.variables.length} vars</small>
              </button>
              <button
                type="button"
                className={`env-use-btn ${activeEnvId === env.id ? 'active' : ''}`}
                onClick={() => onSelectEnv(env.id)}
              >
                {activeEnvId === env.id ? 'Active' : 'Use'}
              </button>
            </div>
          ))}
        </div>

        <form className="env-editor" onSubmit={handleSave}>
          <div className="field-group">
            <label>Environment Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Production"
              required
            />
          </div>

          <div className="env-vars-head">
            <span>Key</span>
            <span>Value</span>
            <span>Secret</span>
            <span />
          </div>

          <div className="env-vars-list">
            {variables.map((v, idx) => (
              <div className="env-var-row" key={idx}>
                <input
                  value={v.key}
                  placeholder="baseUrl"
                  onChange={(e) =>
                    setVariables((prev) => prev.map((row, i) => (i === idx ? { ...row, key: e.target.value } : row)))
                  }
                />
                <input
                  type={v.secret && v.value !== '********' ? 'password' : 'text'}
                  value={v.value}
                  placeholder={v.secret ? 'Secret value' : 'Value'}
                  onChange={(e) =>
                    setVariables((prev) => prev.map((row, i) => (i === idx ? { ...row, value: e.target.value } : row)))
                  }
                />
                <label className="secret-toggle" title="Encrypt and mask value">
                  <input
                    type="checkbox"
                    checked={Boolean(v.secret)}
                    onChange={(e) =>
                      setVariables((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, secret: e.target.checked } : row))
                      )
                    }
                  />
                  <span>Lock</span>
                </label>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setVariables((prev) => prev.filter((_, i) => i !== idx))}
                  title="Remove variable"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="text-action"
            onClick={() => setVariables((prev) => [...prev, { key: '', value: '', secret: false }])}
          >
            + Add variable
          </button>

          {error && <div className="inline-error">{error}</div>}

          <div className="sheet-actions">
            {selectedId && selectedId !== '__new__' && (
              <button type="button" className="btn-danger" onClick={() => handleDelete(selectedId)} disabled={saving}>
                Delete
              </button>
            )}
            <button type="submit" className="btn-primary" disabled={saving || !name.trim()}>
              {saving ? 'Saving…' : selectedId && selectedId !== '__new__' ? 'Save Environment' : 'Create Environment'}
            </button>
          </div>
        </form>
      </div>
    </FluidSheet>
  )
}
