import { useEffect, useRef, useState } from 'react'
import { createSpringDriver, project, rubberband, VelocityTracker } from '../lib/spring.js'

export function FluidSheet({ open, onClose, title, subtitle, children, originRect = null }) {
  const [rendered, setRendered] = useState(open)
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open && !rendered) setRendered(true)
  }

  const [translateY, setTranslateY] = useState(480)
  const [progress, setProgress] = useState(0)
  const [isDragging, setIsDragging] = useState(false)

  const sheetRef = useRef(null)
  const driverRef = useRef(null)
  const trackerRef = useRef(new VelocityTracker(110))
  const dragStateRef = useRef({ active: false, startY: 0, startOffset: 0, pointerId: null })
  const closingRef = useRef(false)

  useEffect(() => {
    const drv = createSpringDriver({
      initial: 480,
      damping: 0.88,
      response: 0.34,
      onUpdate: (val) => {
        setTranslateY(val)
        const height = sheetRef.current?.offsetHeight || 480
        const nextProgress = Math.max(0, Math.min(1, 1 - val / Math.max(240, height)))
        setProgress(nextProgress)
      }
    })
    driverRef.current = drv
    return () => drv.stop()
  }, [])

  useEffect(() => {
    if (open) {
      closingRef.current = false
      requestAnimationFrame(() => {
        const height = sheetRef.current?.offsetHeight || 460
        if (driverRef.current && driverRef.current.getValue() > height) {
          driverRef.current.setImmediate(height)
        }
        driverRef.current?.animateTo(0, { damping: 0.88, response: 0.34 })
      })
    } else if (rendered) {
      closingRef.current = true
      const height = (sheetRef.current?.offsetHeight || 460) + 40
      driverRef.current?.animateTo(height, {
        damping: 1.0,
        response: 0.28,
        onComplete: () => {
          if (closingRef.current) setRendered(false)
        }
      })
    }
  }, [open, rendered])

  useEffect(() => {
    if (!rendered) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [rendered, onClose])

  if (!rendered) return null

  function handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    closingRef.current = false
    driverRef.current?.stop()
    trackerRef.current.reset()
    trackerRef.current.add(e.clientY)
    dragStateRef.current = {
      active: true,
      startY: e.clientY,
      startOffset: Math.max(0, driverRef.current?.getValue() || 0),
      pointerId: e.pointerId
    }
    setIsDragging(true)
  }

  function handlePointerMove(e) {
    const ds = dragStateRef.current
    if (!ds.active || ds.pointerId !== e.pointerId) return
    trackerRef.current.add(e.clientY)
    const rawDelta = ds.startOffset + (e.clientY - ds.startY)
    const height = sheetRef.current?.offsetHeight || 460
    const nextY = rawDelta < 0 ? rubberband(rawDelta, height, 0.45) : rawDelta
    driverRef.current?.setImmediate(nextY)
  }

  function handlePointerEnd(e) {
    const ds = dragStateRef.current
    if (!ds.active || ds.pointerId !== e.pointerId) return
    ds.active = false
    setIsDragging(false)
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    const velocity = trackerRef.current.getVelocity()
    const currentY = driverRef.current?.getValue() || 0
    const height = sheetRef.current?.offsetHeight || 460
    const projectedY = currentY + project(velocity, 0.996)

    if (projectedY > height * 0.38 || currentY > height * 0.48) {
      closingRef.current = true
      driverRef.current?.animateTo(height + 40, {
        velocity,
        damping: 1.0,
        response: 0.28,
        onComplete: () => {
          if (closingRef.current) setRendered(false)
        }
      })
      onClose?.()
    } else {
      closingRef.current = false
      driverRef.current?.animateTo(0, {
        velocity,
        damping: 0.82,
        response: 0.32
      })
    }
  }

  const originStyle = originRect
    ? { transformOrigin: `${originRect.left + originRect.width / 2}px ${originRect.top + originRect.height / 2}px` }
    : { transformOrigin: 'center bottom' }

  const scale = 0.96 + 0.04 * progress

  return (
    <div className="sheet-backdrop" style={{ opacity: progress }} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={sheetRef}
        className={`fluid-sheet ${isDragging ? 'is-dragging' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          ...originStyle,
          transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`
        }}
      >
        <div
          className="sheet-grab-area"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <div className="sheet-grabber" />
          <div className="sheet-header">
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="sheet-close" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
