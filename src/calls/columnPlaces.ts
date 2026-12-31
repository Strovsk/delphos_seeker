import { meanOf } from './freePlace'
import { nodeSize } from './treeModel'

const sweeps = 12

export interface ColumnItem {
  id: string
  height: number
}

interface Block {
  start: number
  count: number
  total: number
}

function spread(items: ColumnItem[], wanted: Map<string, number>, places: Map<string, number>): void {
  const sorted = [...items].sort((one, other) => (wanted.get(one.id) as number) - (wanted.get(other.id) as number))
  const offsets: number[] = []
  sorted.forEach(({ height }, index) => {
    const before = index === 0 ? 0 : offsets[index - 1] + (sorted[index - 1].height + height) / 2 + nodeSize.gapY
    offsets.push(before)
  })
  const blocks: Block[] = []
  sorted.forEach(({ id }, index) => {
    blocks.push({ start: index, count: 1, total: (wanted.get(id) as number) - offsets[index] })
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]
      const before = blocks[blocks.length - 2]
      if (before.total / before.count <= last.total / last.count) break
      blocks.pop()
      before.count += last.count
      before.total += last.total
    }
  })
  for (const { start, count, total } of blocks) {
    for (let index = start; index < start + count; index += 1) places.set(sorted[index].id, total / count + offsets[index])
  }
}

export function columnPlaces(columns: Map<number, ColumnItem[]>, links: { from: string; to: string }[]): Map<string, number> {
  const near = new Map<string, string[]>()
  for (const { from: one, to: other } of links) {
    near.set(one, [...(near.get(one) ?? []), other])
    near.set(other, [...(near.get(other) ?? []), one])
  }
  const outward = [...columns.keys()].filter((order) => order !== 0).sort((one, other) => Math.abs(one) - Math.abs(other))
  const orderOf = new Map([...columns].flatMap(([order, items]) => items.map(({ id }) => [id, order] as const)))
  const places = new Map<string, number>((columns.get(0) ?? []).map(({ id }) => [id, 0]))
  for (let sweep = 0; sweep < sweeps; sweep += 1) {
    const isOutward = sweep % 2 === 0
    for (const order of isOutward ? outward : [...outward].reverse()) {
      const items = columns.get(order) as ColumnItem[]
      const wanted = new Map(items.map(({ id }, index) => {
        const isInner = (other: string) => Math.abs(orderOf.get(other) ?? 0) < Math.abs(order)
        const known = (near.get(id) ?? []).filter((other) => places.has(other) && isInner(other) === isOutward)
        const own = places.get(id) ?? index * 0.001
        return [id, known.length > 0 ? meanOf(known.map((other) => places.get(other) as number)) + index * 0.001 : own]
      }))
      spread(items, wanted, places)
    }
  }
  return places
}
