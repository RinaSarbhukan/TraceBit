import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function Dropdown({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  className = '',
  triggerClassName = '',
  align = 'left',
  ariaLabel,
  footerAction = null,
  renderValue = null
}) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState({ top: 0, left: 0, minWidth: 140, placement: 'bottom' })
  const [highlightedIndex, setHighlightedIndex] = useState(-1)

  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const selectedOption = options.find((opt) => opt.value === value)

  const updatePosition = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const estimatedHeight = Math.min(280, (options.length + (footerAction ? 1 : 0)) * 36 + 16)
    const spaceBelow = window.innerHeight - rect.bottom
    const flipUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight
    const minWidth = Math.max(rect.width, 150)

    let left = align === 'right' ? rect.right - minWidth : rect.left
    left = Math.max(8, Math.min(left, window.innerWidth - minWidth - 8))

    setCoords({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left,
      minWidth,
      placement: flipUp ? 'top' : 'bottom'
    })
  }, [align, options.length, footerAction])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return

    function handleOutside(e) {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return
      setOpen(false)
    }

    function handleKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    function handleScrollOrResize(e) {
      if (menuRef.current?.contains(e.target)) return
      updatePosition()
    }

    document.addEventListener('pointerdown', handleOutside)
    window.addEventListener('keydown', handleKey)
    window.addEventListener('resize', handleScrollOrResize)
    window.addEventListener('scroll', handleScrollOrResize, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('resize', handleScrollOrResize)
      window.removeEventListener('scroll', handleScrollOrResize, true)
    }
  }, [open, updatePosition])

  function toggleOpen() {
    setOpen((prev) => {
      const next = !prev
      if (next) {
        const idx = options.findIndex((o) => o.value === value)
        setHighlightedIndex(idx >= 0 ? idx : 0)
      }
      return next
    })
  }

  function handleTriggerKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        const idx = options.findIndex((o) => o.value === value)
        setHighlightedIndex(idx >= 0 ? idx : 0)
        setOpen(true)
        return
      }
      setHighlightedIndex((prev) => {
        if (e.key === 'ArrowDown') return (prev + 1) % options.length
        return (prev - 1 + options.length) % options.length
      })
    } else if ((e.key === 'Enter' || e.key === ' ') && open) {
      e.preventDefault()
      const chosen = options[highlightedIndex]
      if (chosen) {
        onChange(chosen.value)
        setOpen(false)
      }
    }
  }

  const menuNode = open
    ? createPortal(
        <div
          ref={menuRef}
          className={`dropdown-menu placement-${coords.placement} align-${align}`}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          style={{
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            minWidth: `${coords.minWidth}px`
          }}
        >
          <div className="dropdown-options">
            {options.map((opt, idx) => {
              const isSelected = opt.value === value
              const isHighlighted = idx === highlightedIndex
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  key={String(opt.value)}
                  className={`dropdown-option ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''} ${opt.tone ? `tone-${opt.tone}` : ''}`}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                >
                  <span className="dropdown-option-label">{opt.label}</span>
                  {isSelected && <span className="dropdown-check" aria-hidden="true">✓</span>}
                </button>
              )
            })}
          </div>
          {footerAction && (
            <div className="dropdown-footer">
              <button
                type="button"
                className="dropdown-footer-btn"
                onClick={() => {
                  setOpen(false)
                  footerAction.onClick()
                }}
              >
                {footerAction.label}
              </button>
            </div>
          )}
        </div>,
        document.body
      )
    : null

  return (
    <div className={`dropdown-wrap ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`dropdown-trigger ${open ? 'is-open' : ''} ${triggerClassName}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={toggleOpen}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="dropdown-value">
          {renderValue ? renderValue(selectedOption) : (selectedOption?.label ?? placeholder)}
        </span>
        <svg className="dropdown-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {menuNode}
    </div>
  )
}
