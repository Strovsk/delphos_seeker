import { useEffect, useRef, type RefObject } from 'react'
import type { StageView } from './dotField'

const wheelStep = 1.15
const clickLimit = 3

interface StageInput {
  view: RefObject<StageView>
  target: () => StageView
  touched: RefObject<boolean>
  look: (view: StageView) => void
  zoomTo: (zoom: number, at?: { clientX: number; clientY: number }) => void
  onUndo: () => void
  onRedo: () => void
  onTap?: () => void
}

export function useStageInput(stage: RefObject<HTMLDivElement | null>, { view, target, touched, look, zoomTo, onUndo, onRedo, onTap }: StageInput): void {
  const commands = useRef({ onUndo, onRedo, onTap })
  commands.current = { onUndo, onRedo, onTap }
  useEffect(() => {
    const box = stage.current
    if (!box) return undefined
    let inside = false
    let holdsSpace = false
    const holdSpace = (value: boolean) => {
      holdsSpace = value
      box.toggleAttribute('data-space', value)
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? box.clientHeight : 1
      const { x, y, zoom } = view.current
      if (event.ctrlKey || event.metaKey) {
        const isTouchpad = Math.abs(event.deltaY) < 40 && event.deltaMode === 0
        const wheel = event.deltaY < 0 ? wheelStep : 1 / wheelStep
        zoomTo(target().zoom * (isTouchpad ? Math.exp(-event.deltaY * 0.01) : wheel), event)
        return
      }
      touched.current = true
      if (event.shiftKey) look({ x: x - (event.deltaY || event.deltaX) * unit, y, zoom })
      else look({ x: x - event.deltaX * unit, y: y - event.deltaY * unit, zoom })
    }
    const onDown = (event: PointerEvent) => {
      const isBackground = !(event.target as Element).closest('.call-node, .image-view__picture, button')
      const canPan = event.button === 1 || (event.button === 0 && (holdsSpace || isBackground))
      if (!canPan) return
      event.preventDefault()
      event.stopPropagation()
      const from = { ...view.current }
      let isMoving = false
      box.setAttribute('data-panning', '')
      box.setPointerCapture(event.pointerId)
      const onMove = (move: PointerEvent) => {
        const dx = move.clientX - event.clientX
        const dy = move.clientY - event.clientY
        isMoving ||= Math.hypot(dx, dy) > clickLimit
        if (!isMoving) return
        touched.current = true
        look({ x: from.x + dx, y: from.y + dy, zoom: from.zoom })
      }
      const onEnd = (end: PointerEvent) => {
        const isTap = end.type === 'pointerup' && event.button === 0 && !holdsSpace && !isMoving
        if (isTap) commands.current.onTap?.()
        box.removeAttribute('data-panning')
        box.removeEventListener('pointermove', onMove)
        box.removeEventListener('pointerup', onEnd)
        box.removeEventListener('pointercancel', onEnd)
      }
      box.addEventListener('pointermove', onMove)
      box.addEventListener('pointerup', onEnd)
      box.addEventListener('pointercancel', onEnd)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping = (event.target as Element).closest?.('input, textarea')
      if (!inside || isTyping) return
      if (event.code === 'Space') {
        event.preventDefault()
        holdSpace(true)
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      if (event.shiftKey) commands.current.onRedo()
      else commands.current.onUndo()
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || !holdsSpace) return
      event.preventDefault()
      holdSpace(false)
    }
    const onBlur = () => holdSpace(false)
    const onEnter = () => (inside = true)
    const onLeave = () => (inside = false)
    const onMiddle = (event: MouseEvent) => event.button === 1 && event.preventDefault()
    box.addEventListener('wheel', onWheel, { passive: false })
    box.addEventListener('pointerdown', onDown, true)
    box.addEventListener('mousedown', onMiddle)
    box.addEventListener('pointerenter', onEnter)
    box.addEventListener('pointerleave', onLeave)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      box.removeEventListener('wheel', onWheel)
      box.removeEventListener('pointerdown', onDown, true)
      box.removeEventListener('mousedown', onMiddle)
      box.removeEventListener('pointerenter', onEnter)
      box.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [stage, view, target, touched, look, zoomTo])
}
