import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface TooltipProps {
  content: ReactNode
  children: ReactNode
  onlyWhenTruncated?: boolean
  className?: string
  mono?: boolean
  below?: boolean
}
export function Tooltip({ content, children, onlyWhenTruncated = false, className, mono = false, below: startsBelow = false }: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null)
  const timer = useRef<number>(0)
  const [box, setBox] = useState<{ left: number; top: number; bottom: number; below: boolean } | null>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    if (!box || !tip.current) return
    const width = tip.current.offsetWidth
    const left = box.left - width / 2
    const right = box.left + width / 2
    const hasNoRoomAbove = !box.below && box.top - tip.current.offsetHeight < 8
    const hasMoreRoomBelow = window.innerHeight - box.bottom > box.top
    if (hasNoRoomAbove && hasMoreRoomBelow) setBox({ ...box, top: box.bottom + 6, below: true })
    setShift(left < 8 ? 8 - left : right > window.innerWidth - 8 ? window.innerWidth - 8 - right : 0)
  }, [box])
  const show = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const el = anchor.current
      if (!el) return
      if (onlyWhenTruncated && el.scrollWidth <= el.clientWidth) return
      const rect = el.getBoundingClientRect()
      const below = startsBelow || rect.top < 70
      setShift(0)
      setBox({ left: rect.left + rect.width / 2, top: below ? rect.bottom + 6 : rect.top - 6, bottom: rect.bottom, below })
    }, 280)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setBox(null)
  }
  return (
    <>
      <span ref={anchor} className={className} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onPointerDown={hide}>
        {children}
      </span>
      {box && content &&
        createPortal(
          <div ref={tip} role="tooltip" className={`dx-tip${box.below ? ' dx-tip--below' : ''}${mono ? ' mono' : ''}`} style={{ left: box.left + shift, top: box.top, ['--dx-tip-arrow' as string]: `${-shift}px` }}>
            {content}
          </div>,
          document.body
        )}
    </>
  )
}
