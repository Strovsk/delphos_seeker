import type { CallGraph, Side } from './callGraph'
import { columnPlaces, type ColumnItem } from './columnPlaces'
import { fileGraph, fileNodeId, type FileGraph, type FileVisit } from './fileGraph'
import { fileEdges, fileNode, cutVisits, restId, restNode } from './fileNodes'
import { heldColumns } from './heldPlaces'
import { centerHeight, centerId, centerWidth, nodeSize, type TreeEdge, type TreeLayout, type TreeNode, type TreeOptions } from './treeModel'

const shownPerColumn = 20
const createdToGroup = 2
const padding = 10
const slotHeight = 6
const step = nodeSize.width + nodeSize.gapX

function innerFiles(files: FileGraph, side: Side): Map<string, string[]> {
  const inner = new Map<string, string[]>()
  for (const { from, to } of files.links.values()) {
    const [outer, near] = side === 'in' ? [from, to] : [to, from]
    if (files.visits.get(outer)?.side !== side || files.visits.get(near)?.side !== side) continue
    inner.set(outer, [...(inner.get(outer) ?? []), near])
  }
  return inner
}

function columnOf(files: FileGraph): Map<string, number> {
  const columns = new Map<string, number>()
  for (const side of ['in', 'out'] as const) {
    const inner = innerFiles(files, side)
    const open = new Set<string>()
    const distance = (file: string): number => {
      const known = columns.get(file)
      if (known !== undefined) return Math.abs(known)
      open.add(file)
      const next = (inner.get(file) ?? []).filter((other) => !open.has(other))
      const longest = 1 + Math.max(0, ...next.map(distance))
      open.delete(file)
      columns.set(file, side === 'in' ? -longest : longest)
      return longest
    }
    for (const visit of files.visits.values()) if (visit.side === side) distance(visit.file)
  }
  return columns
}

function onlyCreated(graph: CallGraph, files: FileGraph): Set<string> {
  const links = [...files.links.values()]
  const calling = new Set(links.map((link) => link.from))
  const isCreated = ({ file, side }: FileVisit) => {
    const own = links.filter((link) => link.to === file)
    return side === 'out' && !calling.has(file) && own.every((link) => link.links.every(({ call }) => graph.data.calls[call].kind === 'new'))
  }
  return new Set([...files.visits.values()].filter(isCreated).map(({ file }) => file))
}

function columnNodes(graph: CallGraph, files: FileGraph, options: TreeOptions, ids: Map<string, string>): Map<number, TreeNode[]> {
  const groups = new Map<number, FileVisit[]>()
  const columns = columnOf(files)
  const created = onlyCreated(graph, files)
  for (const visit of files.visits.values()) {
    const order = columns.get(visit.file) as number
    groups.set(order, [...(groups.get(order) ?? []), visit])
  }
  const cuts = [...groups].map(([order, visits]) => {
    const key = `column:${order}`
    const createdKey = `${key}:new`
    const making = visits.filter(({ file }) => created.has(file))
    const isGrouped = making.length >= createdToGroup && !options.uncut.has(createdKey)
    const listed = isGrouped ? visits.filter(({ file }) => !created.has(file)) : visits
    const { shown, rest } = cutVisits(graph, listed, options, options.uncut.has(key) ? Infinity : shownPerColumn)
    shown.forEach(({ side, file }) => ids.set(file, fileNodeId(side, file)))
    rest.forEach(({ file }) => ids.set(file, restId(key)))
    if (isGrouped) making.forEach(({ file }) => ids.set(file, restId(createdKey)))
    return { order, key, createdKey, shown, rest, making: isGrouped ? making : [] }
  })
  return new Map(cuts.map(({ order, key, createdKey, shown, rest, making }) => {
    const nodes = shown.map((visit) => fileNode(graph, files, visit, ids))
    if (rest.length > 0) nodes.push(restNode(key, rest))
    if (making.length > 0) nodes.push(restNode(createdKey, making, true))
    return [order, nodes.map((node) => ({ ...node, level: Math.abs(order) }))]
  }))
}

interface Slots {
  links: { from: string; to: string }[]
  ofEdge: Map<string, string[]>
  items: Map<number, ColumnItem[]>
}

function slotsFor(edges: TreeEdge[], orderOf: Map<string, number>): Slots {
  const links: Slots['links'] = []
  const ofEdge = new Map<string, string[]>()
  const items = new Map<number, ColumnItem[]>()
  const known = new Set<string>()
  for (const { id, from, to } of edges) {
    const first = orderOf.get(from) as number
    const last = orderOf.get(to) as number
    const shared = last <= 0 ? to : from
    const slots: string[] = []
    for (let order = first + 1; order < last; order += 1) {
      const slot = `slot:${shared}@${order}`
      slots.push(slot)
      if (known.has(slot)) continue
      known.add(slot)
      items.set(order, [...(items.get(order) ?? []), { id: slot, height: slotHeight }])
    }
    const stops = [from, ...slots, to]
    stops.slice(1).forEach((stop, index) => links.push({ from: stops[index], to: stop }))
    ofEdge.set(id, slots)
  }
  return { links, ofEdge, items }
}

export function columnLayout(graph: CallGraph, functionCount: number, options: TreeOptions): TreeLayout {
  const files = fileGraph(graph, options)
  const ids = new Map<string, string>()
  const columns = columnNodes(graph, files, options, ids)
  const nodes = [...columns.values()].flat().sort((one, other) => one.level - other.level)
  const orderOf = new Map([...columns].flatMap(([order, list]) => list.map((node) => [node.id, order] as const)))
  orderOf.set(centerId, 0)
  const edges = fileEdges(files.links.values(), ids, new Map(nodes.map((node) => [node.id, node])), orderOf)
  const slots = slotsFor(edges, orderOf)
  const ownHeight = centerHeight(functionCount)
  const items = new Map<number, ColumnItem[]>([[0, [{ id: centerId, height: ownHeight }]]])
  for (const [order, list] of columns) items.set(order, [...list.map(({ id }) => ({ id, height: nodeSize.height })), ...(slots.items.get(order) ?? [])])
  const places = options.held ? heldColumns(items, slots.links, options.held) : columnPlaces(items, slots.links)
  const tops = [...items.values()].flat().map(({ id, height }) => ({ top: (places.get(id) as number) - height / 2, bottom: (places.get(id) as number) + height / 2 }))
  const top = Math.min(...tops.map((item) => item.top)) - 22
  const height = Math.max(...tops.map((item) => item.bottom)) + 22 - top
  const orders = [...items.keys()]
  const centerLeft = padding - Math.min(0, ...orders) * step
  const width = centerLeft + centerWidth + Math.max(0, ...orders) * step + padding
  const xOf = (order: number) => (order < 0 ? centerLeft + order * step + nodeSize.width / 2 : centerLeft + centerWidth + nodeSize.gapX + (order - 1) * step + nodeSize.width / 2)
  const yOf = (id: string) => (places.get(id) as number) - top
  for (const node of nodes) Object.assign(node, { x: xOf(orderOf.get(node.id) as number), y: yOf(node.id) })
  for (const edge of edges) {
    const first = orderOf.get(edge.from) as number
    edge.via = (slots.ofEdge.get(edge.id) ?? []).map((slot, index) => ({ x: xOf(first + index + 1), y: yOf(slot) }))
  }
  const center = { x: centerLeft + centerWidth / 2, y: yOf(centerId), height: ownHeight }
  const itemOrder = [...items].flatMap(([order, list]) => list.map(({ id }) => [id, order] as const))
  const points = new Map(itemOrder.map(([id, order]) => [id, { x: order, y: places.get(id) as number }]))
  return { nodes, edges, lanes: [], isUpright: false, isHeld: false, places: { points, lanes: [] }, callers: files.callers, called: files.called, width, height, center }
}
