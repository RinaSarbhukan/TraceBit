import { useState } from 'react'

function formatHistoryTime(iso) {
  if (!iso) return ''
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 60) return 'just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return new Date(iso).toLocaleDateString()
}

export function Sidebar({
  mode,
  onChangeMode,
  user,
  onLogout,
  theme,
  onToggleTheme,
  collapsed,
  width,
  onToggleCollapse,
  collections,
  expandedIds,
  onToggleCollection,
  activeCollectionId,
  activeRequestId,
  onSelectRequest,
  onNewRequest,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onDeleteRequest,
  onOpenImport,
  onExportCollection,
  history,
  onSelectHistory,
  onClearHistory,
  monitors,
  activeMonitorId,
  onSelectMonitor,
  onOpenNewMonitor,
  onOpenDetect
}) {
  const [creatingCol, setCreatingCol] = useState(false)
  const [newColName, setNewColName] = useState('')
  const [renamingId, setRenamingId] = useState(null)
  const [renameText, setRenameText] = useState('')

  async function submitNewCollection(e) {
    e.preventDefault()
    if (!newColName.trim()) return
    await onCreateCollection(newColName.trim())
    setNewColName('')
    setCreatingCol(false)
  }

  async function submitRename(e, id) {
    e.preventDefault()
    if (!renameText.trim()) {
      setRenamingId(null)
      return
    }
    await onRenameCollection(id, renameText.trim())
    setRenamingId(null)
  }

  const ratio = Math.max(0, Math.min(1, width / 264))
  const accountName = user?.name || user?.email || 'Account'

  return (
    <aside
      className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}
      style={{ width: `${width}px` }}
      aria-hidden={collapsed && width < 4}
      inert={collapsed && width < 4 ? '' : undefined}
    >
      <div
        className="sidebar-inner"
        style={{
          opacity: ratio,
          transform: `translate3d(${(ratio - 1) * 18}px, 0, 0)`
        }}
      >
        <div className="brand">
          <img className="brand-mark" src="/tracebit-mark.svg" alt="" />
          <span className="brand-name">Tracebit</span>
          {mode === 'tester' && (
            <button
              type="button"
              className="new-req-btn"
              onClick={onNewRequest}
              title="New blank request"
            >
              ＋ New
            </button>
          )}
          <button
            type="button"
            className={`sidebar-collapse-btn ${mode !== 'tester' ? 'push-right' : ''}`}
            onClick={onToggleCollapse}
            title="Collapse sidebar (Ctrl/Cmd + \)"
            aria-label="Collapse sidebar"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
              <path d="M6 2.5V13.5" stroke="currentColor" strokeWidth="1.4" />
              <path d="M10.5 6.5L8.75 8L10.5 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <div className="mode-switcher" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'tester'}
            className={`mode-pill ${mode === 'tester' ? 'active' : ''}`}
            onClick={() => onChangeMode('tester')}
          >
            API Tester
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'monitors'}
            className={`mode-pill ${mode === 'monitors' ? 'active' : ''}`}
            onClick={() => onChangeMode('monitors')}
          >
            Monitors
          </button>
        </div>

        <div className="sidebar-scroll">
          {mode === 'monitors' ? (
            <>
              <div className="sidebar-section">
                <div className="section-heading">
                  <span>Monitors</span>
                  <span className="section-count">{monitors.length}</span>
                </div>

                <div className="collection-actions-bar">
                  <button type="button" className="col-action-btn" onClick={onOpenNewMonitor}>
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                    <span>Add Monitor</span>
                  </button>
                  <button type="button" className="col-action-btn" onClick={onOpenDetect}>
                    <span>Auto-Detect</span>
                  </button>
                </div>

                <div className="collections-tree">
                  {monitors.length === 0 ? (
                    <div className="history-empty-box">No monitors yet.</div>
                  ) : (
                    monitors.map((mon) => (
                      <button
                        type="button"
                        key={mon.id}
                        className={`monitor-sidebar-row ${activeMonitorId === mon.id ? 'active' : ''}`}
                        onClick={() => onSelectMonitor(mon.id)}
                      >
                        <span className={`mon-dot ${mon.active ? mon.status : 'paused'}`} />
                        <span className="saved-request-name">{mon.name}</span>
                        <span className="mon-row-lat">
                          {mon.lastLatencyMs != null ? `${mon.lastLatencyMs}ms` : `${mon.intervalSec}s`}
                        </span>
                      </button>
                    ))
                  )}
                </div>

              </div>
            </>
          ) : (
            <>
          <div className="sidebar-section">
            <div className="section-heading">
              <span>Collections</span>
              <span className="section-count">{collections.length}</span>
            </div>

            <div className="collection-actions-bar">
              <button
                type="button"
                className={`col-action-btn ${creatingCol ? 'is-active' : ''}`}
                onClick={() => setCreatingCol((v) => !v)}
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                <span>Add Collection</span>
              </button>
              <button type="button" className="col-action-btn" onClick={onOpenImport}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M8 10V2.5M8 2.5L5 5.5M8 2.5L11 5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M2.5 11.5V13C2.5 13.55 2.95 14 3.5 14H12.5C13.05 14 13.5 13.55 13.5 13V11.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <span>Import</span>
              </button>
            </div>

            {creatingCol && (
              <form className="inline-create-form" onSubmit={submitNewCollection}>
                <input
                  autoFocus
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="Collection name…"
                />
                <button type="submit">Add</button>
              </form>
            )}

            <div className="collections-tree">
              {collections.length === 0 ? (
                <div className="history-empty-box">No collections yet.</div>
              ) : (
                collections.map((col) => {
                  const isExpanded = expandedIds.includes(col.id)
                  const requests = col.requests || []
                  return (
                    <div className="collection-group" key={col.id}>
                      <div className={`collection-row ${activeCollectionId === col.id ? 'is-current' : ''}`}>
                        {renamingId === col.id ? (
                          <form className="inline-rename-form" onSubmit={(e) => submitRename(e, col.id)}>
                            <input
                              autoFocus
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              onBlur={() => setRenamingId(null)}
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="collection-toggle"
                            onClick={() => onToggleCollection(col.id)}
                          >
                            <span className={`chevron ${isExpanded ? 'open' : ''}`}>›</span>
                            <span className="collection-name">{col.name}</span>
                          </button>
                        )}

                        <div className="collection-row-actions">
                          <button
                            type="button"
                            className="row-mini-btn"
                            onClick={() => onExportCollection(col.id, col.name)}
                            title="Export Postman JSON"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="row-mini-btn"
                            title="Rename"
                            onClick={() => {
                              setRenamingId(col.id)
                              setRenameText(col.name)
                            }}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="row-mini-btn danger"
                            title="Delete collection"
                            onClick={() => onDeleteCollection(col.id)}
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="collection-requests">
                          {requests.length === 0 ? (
                            <div className="empty-tree-hint">Empty</div>
                          ) : (
                            requests.map((req) => (
                              <div
                                key={req.id}
                                className={`saved-request-row ${
                                  activeCollectionId === col.id && activeRequestId === req.id ? 'active' : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  className="saved-request-btn"
                                  onClick={() => onSelectRequest(col.id, req)}
                                >
                                  <span className={`method ${req.method.toLowerCase()}`}>{req.method}</span>
                                  <span className="saved-request-name">{req.name || req.url}</span>
                                </button>
                                <button
                                  type="button"
                                  className="row-mini-btn danger"
                                  title="Delete request"
                                  onClick={() => onDeleteRequest(col.id, req.id)}
                                >
                                  ×
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>

          </div>

          <div className="sidebar-section history-section">
            <div className="section-heading">
              <div className="section-heading-left">
                <span>History</span>
                {history.length > 0 && <span className="section-count">{history.length}</span>}
              </div>
              {history.length > 0 && (
                <button type="button" className="clear-history-btn" onClick={onClearHistory} title="Clear history">
                  Clear
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="history-empty-box">Requests you send appear here.</div>
            ) : (
              <div className="history-list">
                {history.slice(0, 15).map((item, idx) => (
                  <button
                    type="button"
                    className="history-row"
                    key={item.id || idx}
                    onClick={() => onSelectHistory(item)}
                  >
                    <div className="history-row-top">
                      <span className={`method ${item.method.toLowerCase()}`}>{item.method}</span>
                      <span className="history-url">{item.url.replace(/^https?:\/\//, '')}</span>
                    </div>
                    <div className="history-row-meta">
                      <span
                        className={`history-status ${
                          item.status >= 200 && item.status < 300 ? 'ok' : item.status === 0 ? 'err' : 'warn'
                        }`}
                      >
                        {item.status || 'ERR'}
                      </span>
                      <span className="history-dot">·</span>
                      <span className="history-duration">{item.durationMs ?? 0} ms</span>
                      {item.createdAt && (
                        <span className="history-time">{formatHistoryTime(item.createdAt)}</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
            </>
          )}
        </div>

        <div className="sidebar-account">
          <div className="sidebar-user" title={accountName}>
            <span className="sidebar-user-avatar" aria-hidden="true">
              {accountName.charAt(0).toUpperCase()}
            </span>
            <span className="sidebar-user-details">
              <span className="sidebar-user-label">Signed in as</span>
              <span className="sidebar-user-name">{accountName}</span>
            </span>
          </div>
          <div className="sidebar-account-actions">
            <button
              type="button"
              className="sidebar-account-btn"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M8 1.5V3M8 13V14.5M1.5 8H3M13 8H14.5M3.4 3.4L4.5 4.5M11.5 11.5L12.6 12.6M12.6 3.4L11.5 4.5M4.5 11.5L3.4 12.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M13.5 9.8A5.7 5.7 0 0 1 6.2 2.5a5.7 5.7 0 1 0 7.3 7.3Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              )}
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <button type="button" className="sidebar-account-btn" onClick={onLogout}>
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M6.5 2.5H3.75C3.06 2.5 2.5 3.06 2.5 3.75V12.25C2.5 12.94 3.06 13.5 3.75 13.5H6.5M9.5 11L12.5 8L9.5 5M12.5 8H5.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}
