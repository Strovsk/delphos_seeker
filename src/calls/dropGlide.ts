import type { LiveDrag, Point } from './useNodeMoves'

const strongest = 6
const kept = 0.3
const settling = { spring: 0.06, friction: 0.62 }
const returning = { spring: 0.035, friction: 0.68 }
const frameTime = 1000 / 60
const stillAfter = 80

function limited(speed: number): number {
  return strongest * Math.tanh((speed * kept) / strongest)
}

export class PointerSpeed {
  private x = 0
  private y = 0
  private last: { x: number; y: number; at: number } | null = null

  follow({ clientX, clientY }: PointerEvent): void {
    const at = performance.now()
    if (this.last) {
      const elapsed = Math.max(1, at - this.last.at)
      this.x = ((clientX - this.last.x) / elapsed) * frameTime
      this.y = ((clientY - this.last.y) / elapsed) * frameTime
    }
    this.last = { x: clientX, y: clientY, at }
  }

  onRelease(): Point {
    const isStill = !this.last || performance.now() - this.last.at > stillAfter
    return isStill ? { x: 0, y: 0 } : { x: limited(this.x), y: limited(this.y) }
  }
}

export function glideAfterDrop(show: LiveDrag['show'], from: Point, rest: Point, speed: Point, zoom: number): () => void {
  const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const offset = { x: (from.x - rest.x) * zoom, y: (from.y - rest.y) * zoom }
  const isReturning = offset.x !== 0 || offset.y !== 0
  const isStill = Math.hypot(speed.x, speed.y) < 0.2 && !isReturning
  if (isCalm || isStill) return () => undefined
  const { spring, friction } = isReturning ? returning : settling
  const moving = { ...speed }
  let frame = 0
  let before = performance.now()
  let pending = 0
  const step = (now: number) => {
    pending = Math.min(4, pending + Math.max(0, now - before) / frameTime)
    before = now
    while (pending > 0) {
      const part = Math.min(1, pending)
      const slow = friction ** part
      moving.x = (moving.x - offset.x * spring * part) * slow
      moving.y = (moving.y - offset.y * spring * part) * slow
      offset.x += moving.x * part
      offset.y += moving.y * part
      pending -= part
    }
    const energy = Math.abs(offset.x) + Math.abs(offset.y) + Math.abs(moving.x) + Math.abs(moving.y)
    const isMoving = energy > 0.05
    const place = isMoving ? { x: rest.x + offset.x / zoom, y: rest.y + offset.y / zoom } : rest
    const isShown = show(place)
    if (isMoving && isShown) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
