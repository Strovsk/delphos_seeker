import { useCallback, useEffect, useRef, useState } from 'react'

const slack = 350
const roomBelow = 260

interface TrayPlace {
  left: number
  top?: number
  bottom?: number
}

export function useHoverTray() {
  const [place, setPlace] = useState<TrayPlace | null>(null)
  const timer = useRef(0)
  const stay = useCallback(() => window.clearTimeout(timer.current), [])
  const show = useCallback((anchor: HTMLElement) => {
    window.clearTimeout(timer.current)
    const { left, top, bottom } = anchor.getBoundingClientRect()
    const isLow = window.innerHeight - bottom < roomBelow
    const height = isLow ? { bottom: window.innerHeight - top + 6 } : { top: bottom + 6 }
    setPlace({ left: Math.min(left - 8, window.innerWidth - 268), ...height })
  }, [])
  const leave = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setPlace(null), slack)
  }, [])
  const isOpen = place !== null
  useEffect(() => {
    if (!isOpen) return undefined
    const shut = (event: Event) => {
      const isInside = event.target instanceof Element && event.target.closest('.flow-tray') !== null
      if (!isInside) setPlace(null)
    }
    window.addEventListener('pointerdown', shut, true)
    window.addEventListener('wheel', shut, true)
    return () => {
      window.removeEventListener('pointerdown', shut, true)
      window.removeEventListener('wheel', shut, true)
    }
  }, [isOpen])
  useEffect(() => stay, [stay])
  return { place, show, stay, leave }
}
