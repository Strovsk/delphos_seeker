import { useEffect, useRef, useState, type ReactNode } from 'react'

interface MenuPopoverProps {
  className: string
  title?: string
  label: ReactNode
  align?: 'left' | 'right' | 'up'
  children: (close: () => void) => ReactNode
}

export function MenuPopover({ className, title, label, align = 'right', children }: MenuPopoverProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event: PointerEvent) => {
      const isInside = root.current?.contains(event.target as Node)
      if (!isInside) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <span className="menu-popover" ref={root}>
      <button type="button" className={className} title={title} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>
      {open && <span className={`menu-popover__box menu-popover__box--${align}`}>{children(() => setOpen(false))}</span>}
    </span>
  )
}
