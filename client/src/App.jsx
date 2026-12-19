import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import { api } from './lib/api.js'
import { createSpringDriver, project, rubberband, VelocityTracker } from './lib/spring.js'
import { Sidebar } from './components/Sidebar.jsx'
import { RequestBuilder } from './components/RequestBuilder.jsx'
import { ResponseViewer } from './components/ResponseViewer.jsx'
import { EnvironmentsSheet } from './components/EnvironmentsSheet.jsx'
import { DetectSheet } from './components/DetectSheet.jsx'
import { ImportModal } from './components/ImportModal.jsx'
import { Dropdown } from './components/Dropdown.jsx'
import { MonitorsDashboard } from './components/MonitorsDashboard.jsx'
import { MonitorFormSheet } from './components/MonitorFormSheet.jsx'
import { PublicStatusSheet } from './components/PublicStatusSheet.jsx'
import { AuthScreen } from './components/AuthScreen.jsx'
import { runPreRequestScript, runPostResponseScript } from './lib/scriptRunner.js'

const DEFAULT_SCRIPTS = { preRequest: '', postResponse: '' }
const DEFAULT_SETTINGS = { timeoutMs: 15000, followRedirects: true, maxRedirects: 5, saveToHistory: true }

const BLANK_REQUEST = {
  name: 'Untitled request',
  method: 'GET',
  url: '',
  headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
  params: [],
  body: { type: 'none', content: '' },
  auth: { type: 'none' },
  assertions: [],
  scripts: DEFAULT_SCRIPTS,
  settings: DEFAULT_SETTINGS
}

const DEFAULT_SPLIT_HEIGHT = 260
const MIN_SPLIT = 155
const MAX_SPLIT = 500
const SIDEBAR_WIDTH = 264

export function App() {
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [authError, setAuthError] = useState('')

  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('tracebit:theme')
      if (saved === 'dark' || saved === 'light') return saved
    } catch {
      // ignore
    }
    return 'light'
  })

  const [mode, setMode] = useState(() => {
    try {
      const saved = localStorage.getItem('tracebit:mode')
      if (saved === 'tester' || saved === 'monitors') return saved
    } catch {
      // ignore
    }
    return 'tester'
  })
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_WIDTH)
  const sidebarDriverRef = useRef(null)

  const [collections, setCollections] = useState([])
  const [expandedIds, setExpandedIds] = useState([])
  const [activeCollectionId, setActiveCollectionId] = useState(null)
  const [activeRequestId, setActiveRequestId] = useState(null)

  const [monitors, setMonitors] = useState([])
  const [activeMonitorId, setActiveMonitorId] = useState(null)
  const [monitorFormOpen, setMonitorFormOpen] = useState(false)
  const [editingMonitor, setEditingMonitor] = useState(null)
  const [monitorInitialValues, setMonitorInitialValues] = useState(null)
  const [statusPageOpen, setStatusPageOpen] = useState(false)

  const [request, setRequest] = useState(BLANK_REQUEST)
  const [tab, setTab] = useState('Params')
  const [response, setResponse] = useState(null)
  const [responseTab, setResponseTab] = useState('Pretty')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [elapsed, setElapsed] = useState(null)

  const [history, setHistory] = useState([])
  const [environments, setEnvironments] = useState([])
  const [activeEnvId, setActiveEnvId] = useState(null)

  const [envOpen, setEnvOpen] = useState(false)
  const [detectOpen, setDetectOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [renamingReq, setRenamingReq] = useState(false)
  const [toast, setToast] = useState('')

  const [splitHeight, setSplitHeight] = useState(DEFAULT_SPLIT_HEIGHT)
  const [draggingSplit, setDraggingSplit] = useState(false)
  const workspaceRef = useRef(null)
  const splitDriverRef = useRef(null)
  const splitTrackerRef = useRef(new VelocityTracker(100))
  const splitDragRef = useRef({ active: false, startY: 0, startHeight: DEFAULT_SPLIT_HEIGHT, pointerId: null })

  function showToast(msg) {
    setToast(msg)
    setTimeout(() => setToast((curr) => (curr === msg ? '' : curr)), 2200)
  }

  const refreshCollections = useCallback(async (focusCollectionId = null) => {
    try {
      const summaries = await api.listCollections()
      const detailed = await Promise.all(summaries.map((s) => api.getCollection(s.id)))
      setCollections(detailed)
      if (focusCollectionId) {
        setExpandedIds((prev) => (prev.includes(focusCollectionId) ? prev : [...prev, focusCollectionId]))
      }
      return detailed
    } catch {
      return []
    }
  }, [])

  const refreshEnvironments = useCallback(async () => {
    try {
      setEnvironments(await api.listEnvironments())
    } catch {
      // ignore
    }
  }, [])

  const refreshHistory = useCallback(async () => {
    try {
      const data = await api.listHistory()
      setHistory(data.items || [])
    } catch {
      // ignore
    }
  }, [])

  const refreshMonitors = useCallback(async (focusId = null) => {
    try {
      const list = await api.listMonitors()
      setMonitors(list)
      setActiveMonitorId((currentId) => {
        if (focusId) return focusId
        if (list.length > 0 && !list.some((m) => m.id === currentId)) return list[0].id
        return currentId
      })
      return list
    } catch {
      return []
    }
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem('tracebit:theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  useEffect(() => {
    try {
      localStorage.setItem('tracebit:mode', mode)
    } catch {
      // ignore
    }
  }, [mode])

  useEffect(() => {
    if (!user) return
    const pageTitle = mode === 'monitors' ? 'Monitors' : 'Home'
    document.title = `Tracebit | ${pageTitle}`
  }, [mode, user])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  }, [])

  const clearWorkspace = useCallback(() => {
    setUser(null)
    setCollections([])
    setExpandedIds([])
    setActiveCollectionId(null)
    setActiveRequestId(null)
    setMonitors([])
    setActiveMonitorId(null)
    setEnvironments([])
    setActiveEnvId(null)
    setHistory([])
    setResponse(null)
    setError(null)
  }, [])

  useEffect(() => {
    api.setTokenProvider(() => {
      try {
        return localStorage.getItem('tracebit:token')
      } catch {
        return null
      }
    })
    return () => api.setTokenProvider(null)
  }, [])

  useEffect(() => {
    let active = true
    async function restoreSession() {
      let token = null
      try {
        token = localStorage.getItem('tracebit:token')
      } catch {
        setAuthError('Unable to access saved sign-in data in this browser.')
      }
      if (!token) {
        clearWorkspace()
        setAuthReady(true)
        return
      }

      setAuthReady(false)
      clearWorkspace()
      try {
        const currentUser = await api.getCurrentUser()
        if (active) setUser(currentUser)
      } catch (err) {
        if (active) {
          setAuthError(err.message)
          try {
            localStorage.removeItem('tracebit:token')
          } catch {
            // The token will be rejected by the API on the next request.
          }
        }
      } finally {
        if (active) setAuthReady(true)
      }
    }
    restoreSession()
    return () => {
      active = false
    }
  }, [clearWorkspace])

  useEffect(() => {
    if (!user) return
    let active = true
    async function loadWorkspace() {
      try {
        const [summaries, envs, hist, mons] = await Promise.all([
          api.listCollections(),
          api.listEnvironments(),
          api.listHistory(),
          api.listMonitors()
        ])
        const detailed = await Promise.all(summaries.map((s) => api.getCollection(s.id)))
        if (!active) return
        setCollections(detailed)
        setEnvironments(envs)
        setHistory(hist.items || [])
        setMonitors(mons)
        setActiveMonitorId(mons[0]?.id || null)
      } catch (err) {
        if (active) setError({ code: err.code || 'LOAD_ERROR', message: err.message })
      }
    }
    loadWorkspace()
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    const drv = createSpringDriver({
      initial: DEFAULT_SPLIT_HEIGHT,
      damping: 0.88,
      response: 0.32,
      onUpdate: (val) => setSplitHeight(val)
    })
    splitDriverRef.current = drv
    return () => drv.stop()
  }, [])

  useEffect(() => {
    const drv = createSpringDriver({
      initial: SIDEBAR_WIDTH,
      damping: 1.0,
      response: 0.28,
      onUpdate: (val) => setSidebarWidth(Math.max(0, val))
    })
    sidebarDriverRef.current = drv
    return () => drv.stop()
  }, [])

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      sidebarDriverRef.current?.animateTo(next ? 0 : SIDEBAR_WIDTH, {
        damping: 1.0,
        response: 0.28
      })
      return next
    })
  }, [])

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleSidebar])

  async function handleSend() {
    setLoading(true)
    setError(null)
    setElapsed(null)
    const started = performance.now()
    const envVars = Object.fromEntries(
      (activeEnvironment?.variables || []).map((v) => [v.key, v.value])
    )

    const pre = runPreRequestScript(request.scripts?.preRequest, request, envVars)
    if (pre.error) {
      setError({ code: 'SCRIPT_ERROR', message: `Pre-request script: ${pre.error}` })
      setResponse(null)
      setLoading(false)
      return
    }

    try {
      const data = await api.sendProxy(
        pre.request,
        activeEnvId,
        activeRequestId ? activeCollectionId : null
      )
      const post = runPostResponseScript(request.scripts?.postResponse, data, envVars)
      setResponse({
        ...data,
        scriptTests: post.tests,
        scriptLogs: [...pre.logs, ...post.logs],
        scriptError: post.error
      })
      setElapsed(data.timing?.totalMs ?? Math.round(performance.now() - started))
      await refreshHistory()
    } catch (err) {
      setError({ code: err.code || 'ERROR', message: err.message })
      setResponse(null)
      await refreshHistory()
    } finally {
      setLoading(false)
    }
  }

  async function handleSave() {
    setSaving(true)
    try {
      let destColId = activeCollectionId || collections[0]?.id
      if (!destColId) {
        const createdCol = await api.createCollection('My Collection')
        destColId = createdCol.id
      }
      if (activeRequestId) {
        const updated = await api.updateRequest(destColId, activeRequestId, request)
        setRequest(updated)
        showToast('Saved')
      } else {
        const created = await api.saveNewRequest(destColId, request)
        setActiveCollectionId(destColId)
        setActiveRequestId(created.id)
        setRequest(created)
        showToast('Saved to collection')
      }
      await refreshCollections(destColId)
    } catch (err) {
      setError({ code: err.code || 'SAVE_ERROR', message: err.message })
    } finally {
      setSaving(false)
    }
  }

  function handleNewRequest() {
    setActiveRequestId(null)
    setRequest({
      ...BLANK_REQUEST,
      name: 'New request'
    })
    setResponse(null)
    setError(null)
  }

  async function handleCreateCollection(name) {
    const col = await api.createCollection(name)
    setActiveCollectionId(col.id)
    await refreshCollections(col.id)
    showToast(`Created "${col.name}"`)
  }

  async function handleRenameCollection(id, name) {
    await api.renameCollection(id, name)
    await refreshCollections()
  }

  async function handleDeleteCollection(id) {
    await api.deleteCollection(id)
    if (activeCollectionId === id) {
      setActiveCollectionId(null)
      setActiveRequestId(null)
    }
    await refreshCollections()
  }

  async function handleDeleteRequest(collectionId, reqId) {
    await api.deleteRequest(collectionId, reqId)
    if (activeRequestId === reqId) setActiveRequestId(null)
    await refreshCollections()
  }

  function handleSelectRequest(collectionId, req) {
    setActiveCollectionId(collectionId)
    setActiveRequestId(req.id)
    setRequest({
      ...req,
      headers: req.headers || [],
      params: req.params || [],
      body: req.body || { type: 'none', content: '' },
      auth: req.auth || { type: 'none' },
      assertions: req.assertions || [],
      scripts: req.scripts || DEFAULT_SCRIPTS,
      settings: req.settings || DEFAULT_SETTINGS
    })
    setError(null)
  }

  function handleSelectHistory(item) {
    setActiveRequestId(null)
    setRequest((prev) => ({
      ...prev,
      id: undefined,
      name: `${item.method} ${item.url}`,
      method: item.method,
      url: item.url
    }))
  }

  async function handleClearHistory() {
    await api.clearHistory()
    setHistory([])
  }

  function handleToggleCollection(id) {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function handleImportedCollection(col) {
    const detailed = await refreshCollections(col.id)
    const found = detailed.find((c) => c.id === col.id)
    if (found?.requests?.length > 0) {
      handleSelectRequest(found.id, found.requests[0])
    }
    showToast(`Imported "${col.name}"`)
  }

  async function handleDetectedCollection(collectionId) {
    const detailed = await refreshCollections(collectionId)
    const found = detailed.find((c) => c.id === collectionId)
    if (found?.requests?.length > 0) {
      handleSelectRequest(found.id, found.requests[0])
    }
  }

  function onSplitPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.currentTarget.setPointerCapture(e.pointerId)
    splitDriverRef.current?.stop()
    splitTrackerRef.current.reset()
    splitTrackerRef.current.add(e.clientY)
    splitDragRef.current = {
      active: true,
      startY: e.clientY,
      startHeight: splitDriverRef.current?.getValue() ?? splitHeight,
      pointerId: e.pointerId
    }
    setDraggingSplit(true)
  }

  function onSplitPointerMove(e) {
    const ds = splitDragRef.current
    if (!ds.active || ds.pointerId !== e.pointerId) return
    splitTrackerRef.current.add(e.clientY)
    const workspaceHeight = workspaceRef.current?.clientHeight || 720
    const maxBound = Math.min(MAX_SPLIT, Math.max(240, workspaceHeight - 240))
    const raw = ds.startHeight + (e.clientY - ds.startY)

    let bounded = raw
    if (raw < MIN_SPLIT) {
      bounded = MIN_SPLIT + rubberband(raw - MIN_SPLIT, 180, 0.5)
    } else if (raw > maxBound) {
      bounded = maxBound + rubberband(raw - maxBound, 180, 0.5)
    }
    splitDriverRef.current?.setImmediate(bounded)
  }

  function onSplitPointerUp(e) {
    const ds = splitDragRef.current
    if (!ds.active || ds.pointerId !== e.pointerId) return
    ds.active = false
    setDraggingSplit(false)
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    const velocity = splitTrackerRef.current.getVelocity()
    const current = splitDriverRef.current?.getValue() ?? splitHeight
    const workspaceHeight = workspaceRef.current?.clientHeight || 720
    const maxBound = Math.min(MAX_SPLIT, Math.max(240, workspaceHeight - 240))

    const projected = current + project(velocity, 0.994) * 0.25
    const clampedTarget = Math.max(MIN_SPLIT, Math.min(maxBound, projected))

    splitDriverRef.current?.animateTo(clampedTarget, {
      velocity,
      damping: 0.86,
      response: 0.3
    })
  }

  const activeCollection = collections.find((c) => c.id === activeCollectionId)
  const activeEnvironment = environments.find((e) => e.id === activeEnvId) || null
  const activeMonitor = monitors.find((m) => m.id === activeMonitorId) || monitors[0] || null

  async function handleLogout() {
    try {
      localStorage.removeItem('tracebit:token')
    } catch {
      setAuthError('Unable to clear saved sign-in data in this browser.')
    }
    clearWorkspace()
  }

  async function handleExportCollection(id, name) {
    try {
      await api.downloadCollection(id, name)
    } catch (err) {
      setError({ code: err.code || 'EXPORT_ERROR', message: err.message })
      showToast(err.message)
    }
  }

  async function handleDeleteMonitor(id) {
    await api.deleteMonitor(id)
    if (activeMonitorId === id) setActiveMonitorId(null)
    await refreshMonitors()
    showToast('Monitor deleted')
  }

  if (!authReady) {
    return <main className="auth-page"><p>Checking your session…</p></main>
  }

  if (!user) {
    return (
      <AuthScreen
        initialError={authError}
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={({ token, user: authenticatedUser }) => {
          try {
            localStorage.setItem('tracebit:token', token)
          } catch {
            setAuthError('Unable to save sign-in data in this browser.')
            return
          }
          setAuthError('')
          setUser(authenticatedUser)
          setAuthReady(true)
        }}
      />
    )
  }

  return (
    <div className="app-shell">
      <Sidebar
        mode={mode}
        onChangeMode={setMode}
        user={user}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={toggleTheme}
        collapsed={sidebarCollapsed}
        width={sidebarWidth}
        onToggleCollapse={toggleSidebar}
        collections={collections}
        expandedIds={expandedIds}
        onToggleCollection={handleToggleCollection}
        activeCollectionId={activeCollectionId}
        activeRequestId={activeRequestId}
        onSelectRequest={handleSelectRequest}
        onNewRequest={handleNewRequest}
        onCreateCollection={handleCreateCollection}
        onRenameCollection={handleRenameCollection}
        onDeleteCollection={handleDeleteCollection}
        onDeleteRequest={handleDeleteRequest}
        onOpenImport={() => setImportOpen(true)}
        onExportCollection={handleExportCollection}
        history={history}
        onSelectHistory={handleSelectHistory}
        onClearHistory={handleClearHistory}
        monitors={monitors}
        activeMonitorId={activeMonitor?.id || null}
        onSelectMonitor={(id) => {
          setMode('monitors')
          setActiveMonitorId(id)
        }}
        onOpenNewMonitor={() => {
          setEditingMonitor(null)
          setMonitorFormOpen(true)
        }}
        onOpenDetect={() => setDetectOpen(true)}
      />

      <main className="main-stage">
        <header className="topbar">
          <div className="breadcrumb">
            {sidebarCollapsed && (
              <button
                type="button"
                className="sidebar-expand-btn"
                onClick={toggleSidebar}
                title="Expand sidebar (Ctrl/Cmd + \)"
                aria-label="Expand sidebar"
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M6 2.5V13.5" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M9 6.5L10.75 8L9 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {mode === 'monitors' ? (
              <>
                <span className="crumb-root">Monitors</span>
                <span className="crumb-sep">/</span>
                <span className="crumb-name-static">{activeMonitor?.name || 'Overview'}</span>
              </>
            ) : (
              <>
                <span className="crumb-root">{activeCollection?.name || 'Scratchpad'}</span>
                <span className="crumb-sep">/</span>
                {renamingReq ? (
                  <input
                    autoFocus
                    className="crumb-name-input"
                    value={request.name || ''}
                    onChange={(e) => setRequest({ ...request, name: e.target.value })}
                    onBlur={() => setRenamingReq(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') setRenamingReq(false)
                    }}
                    placeholder="Untitled request"
                    aria-label="Request name"
                  />
                ) : (
                  <button
                    type="button"
                    className="crumb-name-btn"
                    onClick={() => setRenamingReq(true)}
                    title="Click to rename request"
                  >
                    {request.name || 'Untitled request'}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="top-actions">
            {mode === 'monitors' ? (
              <>
                <button type="button" className="topbar-pill" onClick={() => setDetectOpen(true)}>
                  <span className="dot-yellow" />
                  Auto-Detect
                </button>
                <button type="button" className="topbar-pill" onClick={() => setStatusPageOpen(true)}>
                  <span className="dot-yellow" />
                  Public Status
                </button>
              </>
            ) : (
              <>
                <button type="button" className="topbar-pill" onClick={() => setDetectOpen(true)}>
                  <span className="dot-yellow" />
                  Auto-Detect
                </button>

                <Dropdown
                  value={activeEnvId || ''}
                  align="right"
                  ariaLabel="Active environment"
                  triggerClassName={`topbar-pill env-dropdown-trigger ${activeEnvironment ? 'has-env' : ''}`}
                  options={[
                    { value: '', label: 'No Environment' },
                    ...environments.map((env) => ({ value: env.id, label: env.name }))
                  ]}
                  onChange={(val) => setActiveEnvId(val || null)}
                  renderValue={() => (activeEnvironment ? activeEnvironment.name : 'Environment')}
                  footerAction={{
                    label: 'Manage environments…',
                    onClick: () => setEnvOpen(true)
                  }}
                />
              </>
            )}

          </div>
        </header>

        {mode === 'monitors' ? (
          <MonitorsDashboard
            monitor={activeMonitor}
            onMonitorUpdated={refreshMonitors}
            onEditMonitor={(mon) => {
              setEditingMonitor(mon)
              setMonitorFormOpen(true)
            }}
            onDeleteMonitor={handleDeleteMonitor}
            onCreateMonitor={() => {
              setEditingMonitor(null)
              setMonitorFormOpen(true)
            }}
            onOpenDetect={() => setDetectOpen(true)}
          />
        ) : (
          <section className="workspace" ref={workspaceRef}>
          <div className="workspace-top" style={{ height: `${splitHeight}px` }}>
            <RequestBuilder
              request={request}
              onChange={setRequest}
              tab={tab}
              onTabChange={setTab}
              onSend={handleSend}
              onSave={handleSave}
              loading={loading}
              saving={saving}
              isSavedRequest={Boolean(activeRequestId)}
            />
          </div>

          <div
            className={`split-handle ${draggingSplit ? 'is-dragging' : ''}`}
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize request and response panes"
            onPointerDown={onSplitPointerDown}
            onPointerMove={onSplitPointerMove}
            onPointerUp={onSplitPointerUp}
            onPointerCancel={onSplitPointerUp}
            onDoubleClick={() =>
              splitDriverRef.current?.animateTo(DEFAULT_SPLIT_HEIGHT, { damping: 0.9, response: 0.3 })
            }
            title="Drag to resize"
          >
            <span className="split-pill" />
          </div>

            <div className="workspace-bottom">
              <ResponseViewer
                response={response}
                error={error}
                elapsed={elapsed}
                responseTab={responseTab}
                onTabChange={setResponseTab}
                loading={loading}
              />
            </div>
          </section>
        )}
      </main>

      {toast && (
        <div className="toast-pill" role="status">
          <span className="dot-yellow" />
          <span>{toast}</span>
        </div>
      )}

      <EnvironmentsSheet
        open={envOpen}
        onClose={() => setEnvOpen(false)}
        environments={environments}
        activeEnvId={activeEnvId}
        onSelectEnv={setActiveEnvId}
        onEnvironmentsChanged={refreshEnvironments}
      />

      <DetectSheet
        open={detectOpen}
        onClose={() => setDetectOpen(false)}
        mode={mode}
        onCollectionCreated={handleDetectedCollection}
        onMonitorsCreated={async (created) => {
          await refreshMonitors(created[0]?.id)
          showToast(`Created ${created.length} monitor${created.length === 1 ? '' : 's'}`)
        }}
      />

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={handleImportedCollection}
      />

      <MonitorFormSheet
        open={monitorFormOpen}
        onClose={() => {
          setMonitorFormOpen(false)
          setMonitorInitialValues(null)
        }}
        editingMonitor={editingMonitor}
        initialValues={monitorInitialValues}
        onSaved={async (saved) => {
          await refreshMonitors(saved.id)
          setMonitorInitialValues(null)
          showToast(editingMonitor ? 'Monitor updated' : 'Monitor created')
        }}
      />

      <PublicStatusSheet
        open={statusPageOpen}
        onClose={() => setStatusPageOpen(false)}
      />
    </div>
  )
}

export default App
