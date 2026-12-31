import { treeBoxes, type Box } from './treeLines'
import type { TreeLayout } from './treeModel'
import type { Moves, Point } from './useNodeMoves'

const roomX = 12
const roomY = 8
const edgeRoom = 8
const tolerance = 0.01

interface Band {
  highest: number
  lowest: number
}

function touches(one: Box, other: Box): boolean {
  const isNearX = Math.abs(one.x - other.x) < (one.width + other.width) / 2 + roomX - tolerance
  return isNearX && Math.abs(one.y - other.y) < (one.height + other.height) / 2 + roomY - tolerance
}

function bandOf(layout: TreeLayout, base: Box): Band | null {
  const lane = layout.lanes.find(({ y, height }) => base.y >= y && base.y <= y + height)
  if (!lane) return null
  return { highest: lane.y + base.height / 2 + edgeRoom, lowest: lane.y + lane.height - base.height / 2 - edgeRoom }
}

function pushedAway(box: Box, from: Box, settled: Box[], band: Band | null): Box {
  const distanceX = (box.width + from.width) / 2 + roomX
  const distanceY = (box.height + from.height) / 2 + roomY
  const sides: Box[] = [
    { ...box, x: from.x - distanceX },
    { ...box, x: from.x + distanceX },
    { ...box, y: from.y - distanceY },
    { ...box, y: from.y + distanceY }
  ]
  const shiftOf = (place: Box) => Math.hypot(place.x - box.x, place.y - box.y)
  const fitsBand = ({ y }: Box) => !band || y === box.y || (y >= band.highest && y <= band.lowest)
  const isFree = (place: Box) => fitsBand(place) && !settled.some((other) => touches(place, other))
  const free = sides.filter(isFree).sort((one, other) => shiftOf(one) - shiftOf(other))
  if (free.length > 0) return free[0]
  const slides = [-1, 1].map((way) => {
    const place = { ...box }
    let blocker = settled.find((other) => touches(place, other))
    while (blocker) {
      place.x = blocker.x + way * ((box.width + blocker.width) / 2 + roomX)
      blocker = settled.find((other) => touches(place, other))
    }
    return place
  })
  return shiftOf(slides[0]) <= shiftOf(slides[1]) ? slides[0] : slides[1]
}

export function nodePlaces(layout: TreeLayout, moves: Moves): Map<string, Box> {
  const bases = treeBoxes(layout, (_id, base) => base)
  const places = new Map(bases)
  const pushers = [...moves.keys()].filter((id) => bases.has(id)).reverse()
  for (const id of pushers) {
    const base = bases.get(id) as Box
    const move = moves.get(id) as Point
    places.set(id, { ...base, x: base.x + move.x, y: base.y + move.y })
  }
  const waiting = new Set(places.keys())
  const settled: Box[] = []
  for (const id of pushers) {
    if (!waiting.delete(id)) continue
    const pending = [places.get(id) as Box]
    const blocker = settled.find((other) => touches(pending[0], other))
    if (blocker) pending[0] = pushedAway(pending[0], blocker, settled, bandOf(layout, bases.get(id) as Box))
    places.set(id, pending[0])
    settled.push(pending[0])
    while (pending.length > 0) {
      const from = pending.shift() as Box
      for (const nextId of waiting) {
        const next = places.get(nextId) as Box
        if (!touches(from, next)) continue
        const place = pushedAway(next, from, settled, bandOf(layout, bases.get(nextId) as Box))
        waiting.delete(nextId)
        places.set(nextId, place)
        settled.push(place)
        pending.push(place)
      }
    }
  }
  return places
}

export function moveInsideLane(layout: TreeLayout, id: string, move: Point): Point {
  const base = treeBoxes(layout, (_id, place) => place).get(id)
  const band = base ? bandOf(layout, base) : null
  if (!base || !band) return move
  const y = Math.max(band.highest, Math.min(band.lowest, base.y + move.y))
  return { x: move.x, y: y - base.y }
}
