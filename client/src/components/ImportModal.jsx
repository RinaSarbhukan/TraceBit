import { useState } from 'react'
import { FluidSheet } from './FluidSheet.jsx'
import { api } from '../lib/api.js'

export function ImportModal({ open, onClose, onImported }) {
  const [rawJson, setRawJson] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setRawJson(String(reader.result || ''))
    reader.readAsText(file)
  }

  async function handleImport(e) {
    e.preventDefault()
    setError('')
    let parsed
    try {
      parsed = JSON.parse(rawJson)
    } catch {
      setError('Invalid JSON format. Please provide a valid Postman v2.1 collection JSON.')
      return
    }
    setLoading(true)
    try {
      const col = await api.importPostman(parsed)
      setRawJson('')
      onImported?.(col)
      onClose?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <FluidSheet
      open={open}
      onClose={onClose}
      title="Import Postman v2.1 Collection"
      subtitle="Upload a .postman_collection.json file or paste its JSON payload below."
    >
      <form className="import-form" onSubmit={handleImport}>
        <label className="file-drop">
          <input type="file" accept=".json,application/json" onChange={handleFile} />
          <span>Choose Postman JSON file…</span>
        </label>

        <textarea
          rows={10}
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          placeholder='{"info":{"name":"My API"},"item":[...]}'
          required
        />

        {error && <div className="inline-error">{error}</div>}

        <div className="sheet-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={loading || !rawJson.trim()}>
            {loading ? 'Importing…' : 'Import Collection'}
          </button>
        </div>
      </form>
    </FluidSheet>
  )
}
