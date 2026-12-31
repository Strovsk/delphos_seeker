import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'

const edge = 8
const start = { right: 14, top: 100 }

export function useWindowPlace() {
  const box = useRef<HTMLDivElement>(null)
  const place = useRef<{ x: number; y: number } | null>(null)
  const drop = useRef<(() => void) | null>(null)

  const paint = useCallback(() => {
    const element = box.current
    const area = element?.offsetParent
    if (!element || !area) return
    const wanted = place.current ?? { x: area.clientWidth - element.offsetWidth - start.right, y: start.top }
    const x = Math.max(edge, Math.min(area.clientWidth - element.offsetWidth - edge, wanted.x))
    const y = Math.max(edge, Math.min(area.clientHeight - element.offsetHeight - edge, wanted.y))
    if (place.current) place.current = { x, y }
    element.style.translate = `${x}px ${y}px`
  }, [])

  useLayoutEffect(() => {
    const area = box.current?.offsetParent
    if (!area || !box.current) return undefined
    const observer = new ResizeObserver(paint)
    observer.observe(area)
    observer.observe(box.current)
    paint()
    return () => observer.disconnect()
  }, [paint])

  useEffect(() => () => drop.current?.(), [])

  const grab = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const isButton = (event.target as HTMLElement).closest('button') !== null
    const element = box.current
    const area = element?.offsetParent
    if (event.button !== 0 || isButton || !element || !area) return
    event.preventDefault()
    const from = element.getBoundingClientRect()
    const outer = area.getBoundingClientRect()
    const gap = { x: event.clientX - from.left + outer.left, y: event.clientY - from.top + outer.top }
    const move = (next: PointerEvent) => {
      place.current = { x: next.clientX - gap.x, y: next.clientY - gap.y }
      paint()
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      drop.current = null
    }
    drop.current = stop
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }, [paint])

  return { box, grab }
}
