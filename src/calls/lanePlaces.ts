import { meanOf } from './freePlace'
import { centerId, nodeSize } from './treeModel'

const perRow = 8
const rowGap = 38
const lanePadding = 25
const sweeps = 10
const step = nodeSize.width + nodeSize.gapX

export interface Lane {
  key: string
  names: string[]
  ids: string[]
}

export interface PlacedLane {
  key: string
  name: string
  y: number
  height: number
}

export interface LanePlaces {
  points: Map<string, { x: number; y: number }>
  lanes: PlacedLane[]
  height: number
}

function rowsOf(count: number): number {
  return Math.ceil(count / perRow)
}

function spread(ids: string[], wanted: Map<string, number>, gap: number): Map<string, number> {
  const sorted = [...ids].sort((one, other) => (wanted.get(one) as number) - (wanted.get(other) as number))
  const blocks: { start: number; count: number; total: number }[] = []
  sorted.forEach((id, index) => {
    blocks.push({ start: index, count: 1, total: (wanted.get(id) as number) - index * gap })
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]
      const before = blocks[blocks.length - 2]
      if (before.total / before.count <= last.total / last.count) break
      blocks.pop()
      before.count += last.count
      before.total += last.total
    }
  })
  const places = new Map<string, number>()
  for (const { start, count, total } of blocks) {
    for (let index = start; index < start + count; index += 1) places.set(sorted[index], total / count + index * gap)
  }
  return places
}

function columns(lanes: Lane[], links: Iterable<{ from: string; to: string }>): Map<string, number> {
  const laneOf = new Map(lanes.flatMap(({ ids }, index) => ids.map((id) => [id, index] as const)))
  const near = new Map<string, string[]>()
  for (const { from, to } of links) {
    if (laneOf.get(from) === laneOf.get(to)) continue
    near.set(from, [...(near.get(from) ?? []), to])
    near.set(to, [...(near.get(to) ?? []), from])
  }
  const x = new Map<string, number>()
  for (const { ids } of lanes) ids.forEach((id, index) => x.set(id, ((index - (ids.length - 1) / 2) * step) / rowsOf(ids.length)))
  for (let sweep = 0; sweep < sweeps; sweep += 1) {
    const ordered = sweep % 2 === 0 ? lanes : [...lanes].reverse()
    for (const { ids } of ordered) {
      const wanted = new Map(ids.map((id) => {
        const others = near.get(id) ?? []
        const places = others.map((other) => x.get(other) as number)
        return [id, places.length > 0 ? meanOf(places) : (x.get(id) as number)]
      }))
      for (const [id, place] of spread(ids, wanted, step / rowsOf(ids.length))) x.set(id, place)
    }
  }
  return x
}

export function lanePlaces(lanes: Lane[], links: Iterable<{ from: string; to: string }>, centerHeight: number): LanePlaces {
  const x = columns(lanes, links)
  const points = new Map<string, { x: number; y: number }>()
  let top = 0
  const placed = lanes.map(({ key, names, ids }) => {
    const rows = rowsOf(ids.length)
    const sorted = [...ids].sort((one, other) => (x.get(one) as number) - (x.get(other) as number))
    const centerRow = sorted.indexOf(centerId) < 0 ? -1 : sorted.indexOf(centerId) % rows
    let y = top + lanePadding
    for (let row = 0; row < rows; row += 1) {
      const rowHeight = row === centerRow ? Math.max(centerHeight, nodeSize.height) : nodeSize.height
      sorted.filter((_id, index) => index % rows === row).forEach((id) => points.set(id, { x: x.get(id) as number, y: y + rowHeight / 2 }))
      y += rowHeight + rowGap
    }
    const height = y - rowGap + lanePadding - top
    const lane = { key, name: names.join(' · '), y: top, height }
    top += height
    return lane
  })
  return { points, lanes: placed, height: top }
}
