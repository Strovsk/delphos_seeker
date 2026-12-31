import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { StageView } from './dotField'

const stiffness = 0.0145
const stepMs = 4
const fastest = 0.03
const closeEnough = 0.002

interface Glide {
  from: StageView
  to: StageView
  done: number
  speed: number
  before: number
}

function between(from: number, to: number, part: number): number {
  return from + (to - from) * part
}

function viewAt({ from, to, done }: Glide): StageView {
  const zoom = from.zoom * (to.zoom / from.zoom) ** done
  const isZooming = Math.abs(to.zoom - from.zoom) > 0.0001
  const part = isZooming ? (zoom - from.zoom) / (to.zoom - from.zoom) : done
  return { x: between(from.x, to.x, part), y: between(from.y, to.y, part), zoom }
}

function advance(glide: Glide, elapsed: number): void {
  for (let left = elapsed; left > 0; left -= stepMs) {
    const time = Math.min(stepMs, left)
    glide.speed += (stiffness * stiffness * (1 - glide.done) - 2 * stiffness * glide.speed) * time
    glide.done += glide.speed * time
  }
}

function keptSpeed(glide: Glide | null, from: StageView, to: StageView): number {
  if (!glide) return 0
  const zoomSpeed = glide.speed * Math.log(glide.to.zoom / glide.from.zoom)
  const distance = Math.log(to.zoom / from.zoom)
  if (Math.abs(distance) < 0.0001) return 0
  return Math.max(-fastest, Math.min(fastest, zoomSpeed / distance))
}

export function useCameraGlide(stage: RefObject<HTMLDivElement | null>, view: RefObject<StageView>, draw: (view: StageView) => void) {
  const glide = useRef<Glide | null>(null)
  const frame = useRef(0)

  const stopGlide = useCallback(() => {
    cancelAnimationFrame(frame.current)
    glide.current = null
    stage.current?.removeAttribute('data-gliding')
  }, [stage])

  const glideTo = useCallback(
    (to: StageView) => {
      const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (isCalm) {
        draw(to)
        return
      }
      const step = (now: number) => {
        const current = glide.current
        if (!current) return
        const elapsed = Math.min(50, Math.max(0, now - current.before))
        current.before = now
        advance(current, elapsed)
        if (Math.abs(1 - current.done) < closeEnough) {
          const last = current.to
          stopGlide()
          draw(last)
          return
        }
        const next = viewAt(current)
        frame.current = requestAnimationFrame(step)
        draw(next)
      }
      cancelAnimationFrame(frame.current)
      const before = glide.current?.before ?? performance.now()
      const speed = keptSpeed(glide.current, view.current, to)
      glide.current = { from: view.current, to, done: 0, speed, before }
      stage.current?.setAttribute('data-gliding', '')
      frame.current = requestAnimationFrame(step)
    },
    [stage, view, draw, stopGlide]
  )

  const target = useCallback(() => glide.current?.to ?? view.current, [view])

  useEffect(() => stopGlide, [stopGlide])

  return { target, glideTo, stopGlide }
}
