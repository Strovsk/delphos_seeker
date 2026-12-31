import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Spread } from './nodeSpread'
import { PlacePainter } from './placePainter'
import type { Box } from './treeLines'
import type { TreeLayout } from './treeModel'
import { followAttractors, type LiveTree } from './useLiveDrag'

const pace = 95
const longestPause = 50

interface Seen {
  layout: TreeLayout
  spread: Spread | null
  places: ReadonlyMap<string, Box>
}

interface Glide {
  painter: PlacePainter
  frame: number
}

export function useFocusGlide(stage: RefObject<HTMLDivElement | null>, tree: RefObject<LiveTree | null>, { layout, spread, places }: Seen) {
  const seen = useRef<Seen | null>(null)
  const glide = useRef<Glide | null>(null)

  const finishGlide = useCallback(() => {
    const current = glide.current
    if (!current) return
    cancelAnimationFrame(current.frame)
    glide.current = null
    if (tree.current) current.painter.approach(tree.current.places, 1)
  }, [tree])

  useLayoutEffect(() => {
    const before = seen.current
    seen.current = { layout, spread, places }
    const from = glide.current?.painter.shown ?? before?.places
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const canGlide = before?.layout === layout && before.spread !== spread && !isCalm
    if (!canGlide || !from || !stage.current) {
      if (before?.layout === layout) finishGlide()
      else if (glide.current) cancelAnimationFrame(glide.current.frame)
      glide.current = null
      return
    }
    if (glide.current) cancelAnimationFrame(glide.current.frame)
    const painter = new PlacePainter(stage.current, layout, from, (changed, shown) => followAttractors(tree.current, changed, shown))
    const current: Glide = { painter, frame: 0 }
    let last = performance.now()
    const step = (now: number) => {
      const elapsed = Math.min(longestPause, Math.max(0, now - last))
      last = now
      if (painter.approach(places, 1 - Math.exp(-elapsed / pace))) current.frame = requestAnimationFrame(step)
      else glide.current = null
    }
    const away = [...places].filter(([id, place]) => from.get(id)?.x !== place.x || from.get(id)?.y !== place.y)
    painter.paint(new Set(away.map(([id]) => id)))
    current.frame = requestAnimationFrame(step)
    glide.current = current
  }, [stage, tree, layout, spread, places, finishGlide])

  useLayoutEffect(() => () => cancelAnimationFrame(glide.current?.frame ?? 0), [])

  return finishGlide
}
