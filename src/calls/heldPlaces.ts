import type { ColumnItem } from './columnPlaces'
import { freePlace, meanOf, type Obstacle } from './freePlace'
import type { Lane, LanePlaces, PlacedLane } from './lanePlaces'
import { centerId, centerWidth, nodeSize, type HeldPlaces } from './treeModel'

const lanePadding = 25

type Links = Iterable<{ from: string; to: string }>

function neighbours(links: Links): (id: string) => string[] {
  const near = new Map<string, string[]>()
  for (const { from, to } of links) {
    near.set(from, [...(near.get(from) ?? []), to])
    near.set(to, [...(near.get(to) ?? []), from])
  }
  return (id) => near.get(id) ?? []
}

export function heldColumns(columns: Map<number, ColumnItem[]>, links: Links, held: HeldPlaces): Map<string, number> {
  const near = neighbours(links)
  const places = new Map<string, number>([[centerId, 0]])
  const outward = [...columns.keys()].filter((order) => order !== 0).sort((one, other) => Math.abs(one) - Math.abs(other))
  for (const order of outward) {
    const items = columns.get(order) as ColumnItem[]
    const isHeld = ({ id }: ColumnItem) => held.points.get(id)?.x === order
    const obstacles: Obstacle[] = []
    const put = ({ id, height }: ColumnItem, at: number) => {
      places.set(id, at)
      obstacles.push({ at, size: height })
    }
    for (const item of items.filter(isHeld)) put(item, (held.points.get(item.id) as { y: number }).y)
    for (const item of items.filter((other) => !isHeld(other))) {
      const known = near(item.id).filter((id) => places.has(id))
      const wanted = known.length > 0 ? meanOf(known.map((id) => places.get(id) as number)) : 0
      put(item, freePlace(wanted, item.height, nodeSize.gapY, obstacles))
    }
  }
  return places
}

export function heldLanes(lanes: Lane[], links: Links, centerHeight: number, held: HeldPlaces): LanePlaces {
  const near = neighbours(links)
  const points = new Map<string, { x: number; y: number }>()
  const before = new Map(held.lanes.map((lane) => [lane.key, lane]))
  const heightOf = (id: string) => (id === centerId ? centerHeight : nodeSize.height)
  const widthOf = (id: string) => (id === centerId ? centerWidth : nodeSize.width)
  let top = 0
  const placed = lanes.map<PlacedLane>(({ key, names, ids }) => {
    const height = before.get(key)?.height ?? Math.max(...ids.map(heightOf)) + 2 * lanePadding
    const lane = { key, name: names.join(' · '), y: top, height }
    top += height
    return lane
  })
  const isHeld = (id: string, key: string) => {
    const lane = before.get(key)
    const point = held.points.get(id)
    return Boolean(lane && point && point.y >= lane.y && point.y <= lane.y + lane.height)
  }
  lanes.forEach(({ key, ids }, index) => {
    for (const id of ids.filter((other) => isHeld(other, key))) {
      const { x, y } = held.points.get(id) as { x: number; y: number }
      points.set(id, { x, y: y - (before.get(key) as PlacedLane).y + placed[index].y })
    }
  })
  const centerLane = lanes.findIndex(({ ids }) => ids.includes(centerId))
  const outward = lanes.map((lane, index) => ({ lane, index })).sort((one, other) => Math.abs(one.index - centerLane) - Math.abs(other.index - centerLane))
  for (const { lane, index } of outward) {
    const fixed = lane.ids.filter((id) => points.has(id))
    const rows = new Set(fixed.map((id) => (points.get(id) as { y: number }).y))
    if (rows.size === 0) rows.add(placed[index].y + placed[index].height / 2)
    for (const id of lane.ids.filter((other) => !points.has(other))) {
      const known = near(id).filter((other) => points.has(other))
      const wanted = known.length > 0 ? meanOf(known.map((other) => (points.get(other) as { x: number }).x)) : 0
      const options = [...rows].map((y) => {
        const inRow = lane.ids.filter((other) => {
          const point = points.get(other)
          return point && Math.abs(point.y - y) < (heightOf(other) + nodeSize.height) / 2
        })
        const obstacles = inRow.map((other) => ({ at: (points.get(other) as { x: number }).x, size: widthOf(other) }))
        return { x: freePlace(wanted, nodeSize.width, nodeSize.gapX, obstacles), y }
      })
      points.set(id, options.sort((one, other) => Math.abs(one.x - wanted) - Math.abs(other.x - wanted))[0])
    }
  }
  return { points, lanes: placed, height: top }
}
