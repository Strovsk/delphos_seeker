import { useCallback, type RefObject } from 'react'
import type { Attractor } from './dotField'
import { moveInsideLane, nodePlaces } from './nodePlaces'
import { nodeSpread, type Spread } from './nodeSpread'
import { PlacePainter } from './placePainter'
import type { Box } from './treeLines'
import type { TreeLayout } from './treeModel'
import type { LiveDrag, Moves, Point } from './useNodeMoves'

const pace = 65
const longestPause = 50

export interface LiveTree {
  layout: TreeLayout
  moves: Moves
  spread: Spread | null
  places: ReadonlyMap<string, Box>
  attractors: Attractor[]
  wake: () => void
}

export function followAttractors(tree: LiveTree | null, changed: ReadonlySet<string>, shown: ReadonlyMap<string, Box>): void {
  for (const attractor of tree?.attractors ?? []) {
    const box = changed.has(attractor.id) && shown.get(attractor.id)
    if (box) Object.assign(attractor, { x: box.x, y: box.y })
  }
  tree?.wake()
}

export function useLiveDrag(stage: RefObject<HTMLDivElement | null>, tree: RefObject<LiveTree | null>) {
  return useCallback(
    (id: string): LiveDrag | null => {
      const current = tree.current
      const view = stage.current
      const base = current?.layout.nodes.find((node) => node.id === id) ?? current?.layout.center
      const place = current?.places.get(id)
      if (!current || !view || !base || !place) return null
      const { layout, moves, spread } = current
      const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const painter = new PlacePainter(view, layout, current.places, (changed, shown) => followAttractors(tree.current, changed, shown))
      const others = new Map(moves)
      others.delete(id)
      let targets: ReadonlyMap<string, Box> = current.places
      let frame = 0
      let before = 0

      const placesWith = (move: Point) => {
        const next = new Map(others).set(id, move)
        const settled = nodePlaces(layout, next)
        return nodeSpread(layout, settled, spread, [...next.keys()])
      }

      const isAlive = () => tree.current?.layout === layout && painter.holds(id)

      const step = (now: number) => {
        frame = 0
        if (!isAlive()) return
        const elapsed = Math.min(longestPause, Math.max(0, now - before))
        before = now
        if (painter.approach(targets, 1 - Math.exp(-elapsed / pace))) frame = requestAnimationFrame(step)
      }

      const show = (move: Point): boolean => {
        if (!isAlive()) return false
        targets = placesWith(move)
        painter.shown.set(id, targets.get(id) as Box)
        painter.paint(new Set([id]))
        if (isCalm) painter.approach(targets, 1)
        if (frame === 0) {
          before = performance.now()
          frame = requestAnimationFrame(step)
        }
        return true
      }

      const finish = (move: Point) => {
        cancelAnimationFrame(frame)
        if (!show(move)) return
        cancelAnimationFrame(frame)
        frame = 0
        painter.approach(targets, 1)
      }

      const start = { x: place.x - base.x, y: place.y - base.y }
      return { start, show, finish, landing: (move) => moveInsideLane(layout, id, move) }
    },
    [stage, tree]
  )
}
