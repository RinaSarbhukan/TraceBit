import { useEffect, useRef, useState } from 'react'

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Apple Designing Fluid Interfaces exponential-decay momentum projection
export function project(initialVelocityPxPerSec, decelerationRate = 0.998) {
  return ((initialVelocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate)
}

// Apple Designing Fluid Interfaces soft-boundary rubber-banding
export function rubberband(overshoot, dimension, constant = 0.55) {
  if (dimension <= 0) return 0
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

export class VelocityTracker {
  constructor(windowMs = 110) {
    this.windowMs = windowMs
    this.samples = []
  }

  add(value, timestamp = performance.now()) {
    this.samples.push({ value, timestamp })
    const cutoff = timestamp - this.windowMs
    while (this.samples.length > 2 && this.samples[0].timestamp < cutoff) {
      this.samples.shift()
    }
  }

  getVelocity() {
    if (this.samples.length < 2) return 0
    const first = this.samples[0]
    const last = this.samples[this.samples.length - 1]
    const dt = (last.timestamp - first.timestamp) / 1000
    if (dt <= 0.001) return 0
    return (last.value - first.value) / dt
  }

  reset() {
    this.samples = []
  }
}

/**
 * Interruptible Apple-parameterized spring driver (damping ratio + response seconds).
 * Always starts from the current on-screen value and carries velocity through retargeting.
 */
export function createSpringDriver({ initial = 0, damping = 1.0, response = 0.32, onUpdate }) {
  let value = initial
  let target = initial
  let velocity = 0
  let dampingRatio = damping
  let responseSec = response
  let rafId = null
  let lastTime = 0
  let onDone = null

  function step(now) {
    if (!lastTime) lastTime = now
    const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000))
    lastTime = now

    if (prefersReducedMotion()) {
      value = target
      velocity = 0
      rafId = null
      onUpdate?.(value, velocity)
      onDone?.()
      onDone = null
      return
    }

    const omega = (2 * Math.PI) / Math.max(0.05, responseSec)
    const stiffness = omega * omega
    const dampingCoeff = 2 * dampingRatio * omega

    // Sub-step integration for numerical stability even with snappy response
    const subSteps = 2
    const subDt = dt / subSteps
    for (let i = 0; i < subSteps; i++) {
      const displacement = value - target
      const accel = -stiffness * displacement - dampingCoeff * velocity
      velocity += accel * subDt
      value += velocity * subDt
    }

    onUpdate?.(value, velocity)

    if (Math.abs(value - target) < 0.25 && Math.abs(velocity) < 1.5) {
      value = target
      velocity = 0
      rafId = null
      onUpdate?.(value, 0)
      onDone?.()
      onDone = null
      return
    }

    rafId = requestAnimationFrame(step)
  }

  return {
    getValue: () => value,
    getVelocity: () => velocity,
    setImmediate(nextVal) {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = null
      lastTime = 0
      value = nextVal
      target = nextVal
      velocity = 0
      onDone = null
      onUpdate?.(value, 0)
    },
    animateTo(nextTarget, opts = {}) {
      target = nextTarget
      if (typeof opts.velocity === 'number') velocity = opts.velocity
      if (typeof opts.damping === 'number') dampingRatio = opts.damping
      if (typeof opts.response === 'number') responseSec = opts.response
      onDone = opts.onComplete || null

      if (prefersReducedMotion()) {
        value = target
        velocity = 0
        if (rafId) cancelAnimationFrame(rafId)
        rafId = null
        onUpdate?.(value, 0)
        onDone?.()
        onDone = null
        return
      }

      if (!rafId) {
        lastTime = 0
        rafId = requestAnimationFrame(step)
      }
    },
    stop() {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = null
      lastTime = 0
      onDone = null
    }
  }
}

export function useTabIndicator(containerRef, activeKey, deps = []) {
  const [style, setStyle] = useState({ x: 0, width: 0, ready: false })
  const xDriverRef = useRef(null)
  const wDriverRef = useRef(null)
  const stateRef = useRef({ x: 0, width: 0, ready: false })

  useEffect(() => {
    const xDrv = createSpringDriver({
      initial: 0,
      damping: 1.0,
      response: 0.26,
      onUpdate: (x) => {
        stateRef.current.x = x
        setStyle({ ...stateRef.current })
      }
    })
    const wDrv = createSpringDriver({
      initial: 0,
      damping: 1.0,
      response: 0.26,
      onUpdate: (width) => {
        stateRef.current.width = width
        setStyle({ ...stateRef.current })
      }
    })
    xDriverRef.current = xDrv
    wDriverRef.current = wDrv
    return () => {
      xDrv.stop()
      wDrv.stop()
    }
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const activeEl = container.querySelector(`[data-tab-key="${activeKey}"]`)
    if (!activeEl) return

    const nextX = activeEl.offsetLeft
    const nextW = activeEl.offsetWidth

    if (!stateRef.current.ready) {
      stateRef.current.ready = true
      xDriverRef.current?.setImmediate(nextX)
      wDriverRef.current?.setImmediate(nextW)
    } else {
      xDriverRef.current?.animateTo(nextX)
      wDriverRef.current?.animateTo(nextW)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, ...deps])

  return style
}
