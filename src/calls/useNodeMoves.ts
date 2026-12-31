import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { glideAfterDrop, PointerSpeed } from './dropGlide'

export interface Point {
  x: number
  y: number
}

export type Moves = ReadonlyMap<string, Point>

export interface LiveDrag {
  start: Point
  show: (move: Point) => boolean
  finish: (move: Point) => void
  landing: (move: Point) => Point
}

const startsMoving = 5
const edge = 4
const still: Moves = new Map()

export function useNodeMoves(stage: React.RefObject<HTMLDivElement | null>, zoomOf: () => number, startLive: (id: string) => LiveDrag | null) {
  const [moves, setMoves] = useState<Moves>(still)
  const current = useRef<Moves>(still)
  const past = useRef<Moves[]>([])
  const future = useRef<Moves[]>([])
  const dragged = useRef(false)
  const settle = useRef<() => void>(() => undefined)

  useEffect(() => () => settle.current(), [])

  const apply = useCallback((next: Moves) => {
    settle.current()
    current.current = next
    setMoves(next)
  }, [])

  const undo = useCallback(() => {
    const previous = past.current.pop()
    if (!previous) return
    future.current.push(current.current)
    apply(previous)
  }, [apply])

  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next) return
    past.current.push(current.current)
    apply(next)
  }, [apply])

  const reset = useCallback(() => {
    past.current.push(current.current)
    future.current = []
    apply(still)
  }, [apply])

  const grab = useCallback(
    (id: string, event: ReactPointerEvent<HTMLElement>) => {
      const isButton = (event.target as Element).closest('.call-node__more')
      const view = stage.current
      dragged.current = false
      if (event.button !== 0 || isButton || !view) return
      settle.current()
      const element = event.currentTarget
      const speed = new PointerSpeed()
      const { pointerId, clientX, clientY } = event
      const node = element.getBoundingClientRect()
      const limits = view.getBoundingClientRect()
      let start = current.current.get(id) ?? { x: 0, y: 0 }
      const zoom = zoomOf()
      let frame = 0
      let last = start
      let origin = { x: 0, y: 0 }
      let live: LiveDrag | null = null
      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== pointerId) return
        speed.follow(move)
        const fromX = move.clientX - clientX
        const fromY = move.clientY - clientY
        if (!dragged.current) {
          if (Math.hypot(fromX, fromY) < startsMoving) return
          origin = { x: fromX, y: fromY }
          live = startLive(id)
          start = live?.start ?? start
          dragged.current = true
          past.current.push(current.current)
          future.current = []
          element.setPointerCapture(pointerId)
        }
        const dx = fromX - origin.x
        const dy = fromY - origin.y
        const x = Math.max(Math.min(0, limits.left + edge - node.left), Math.min(Math.max(0, limits.right - edge - node.right), dx))
        const y = Math.max(Math.min(0, limits.top + edge - node.top), Math.min(Math.max(0, limits.bottom - edge - node.bottom), dy))
        last = { x: start.x + x / zoom, y: start.y + y / zoom }
        frame ||= requestAnimationFrame(() => {
          frame = 0
          live?.show(last)
        })
      }
      const onEnd = (end: PointerEvent) => {
        if (end.pointerId !== pointerId) return
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onEnd)
        window.removeEventListener('pointercancel', onEnd)
        if (!dragged.current) return
        cancelAnimationFrame(frame)
        if (live) land(live)
        setTimeout(() => (dragged.current = false), 0)
      }
      const land = ({ show, finish, landing }: LiveDrag) => {
        show(last)
        const rest = landing(last)
        const next = new Map(current.current)
        next.delete(id)
        apply(next.set(id, rest))
        const stopGlide = glideAfterDrop(show, last, rest, speed.onRelease(), zoom)
        settle.current = () => {
          settle.current = () => undefined
          stopGlide()
          finish(rest)
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onEnd)
      window.addEventListener('pointercancel', onEnd)
    },
    [apply, stage, zoomOf, startLive]
  )

  const wasDragged = useCallback(() => dragged.current, [])
  return { moves, grab, undo, redo, reset, wasDragged }
}

export type NodeMoves = ReturnType<typeof useNodeMoves>
