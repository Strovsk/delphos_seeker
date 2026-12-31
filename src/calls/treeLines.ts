import { flowColor, manyFlowsColor } from './flowColors'
import type { Point } from './useNodeMoves'
import { centerId, centerWidth, nodeSize, type TreeEdge, type TreeLayout, type TreeNode } from './treeModel'

const laneGap = 5
const parallelLimit = 4
const arrow = 7

export interface TreeLine {
  key: string
  edge: string
  node: string
  flow: number | null
  path: string
  color: string
  dashed: boolean
}

export interface Box extends Point {
  id: string
  width: number
  height: number
}

function throughSlots(from: Box, to: Box, lane: number, slots: Point[]): string {
  const startX = from.x + from.width / 2
  const endX = to.x - to.width / 2 - 3
  const endY = to.y + lane
  let path = `M${startX} ${from.y + lane}`
  let x = startX
  let y = from.y + lane
  const curveTo = (nextX: number, nextY: number) => {
    const bend = (nextX - x) / 2
    path += `C${x + bend} ${y} ${nextX - bend} ${nextY} ${nextX} ${nextY}`
    x = nextX
    y = nextY
  }
  for (const slot of slots) {
    curveTo(slot.x - nodeSize.width / 2, slot.y + lane)
    x = slot.x + nodeSize.width / 2
    path += `L${x} ${y}`
  }
  curveTo(endX, endY)
  return `${path}M${endX - arrow} ${endY - 4}L${endX} ${endY}L${endX - arrow} ${endY + 4}`
}

function curve(from: Box, to: Box, lane: number, isUpright: boolean, via: Point[]): string {
  const startEdge = from.x + from.width / 2
  const endEdge = to.x - to.width / 2
  const slots = via.filter(({ x }) => x - nodeSize.width / 2 > startEdge && x + nodeSize.width / 2 < endEdge)
  if (slots.length > 0) return throughSlots(from, to, lane, slots)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const gapX = Math.abs(dx) - (from.width + to.width) / 2
  const gapY = Math.abs(dy) - (from.height + to.height) / 2
  if (gapX < 0 && gapY < 0) return ''
  if (gapY > 14 && (isUpright || gapX < 14)) {
    const way = dy > 0 ? 1 : -1
    const startY = from.y + (way * from.height) / 2
    const endY = to.y - way * (to.height / 2 + 3)
    const bend = (endY - startY) / 2
    const startX = from.x + lane
    const endX = to.x + lane
    return `M${startX} ${startY}C${startX} ${startY + bend} ${endX} ${endY - bend} ${endX} ${endY}M${endX - 4} ${endY - arrow * way}L${endX} ${endY}L${endX + 4} ${endY - arrow * way}`
  }
  const way = dx > 0 ? 1 : -1
  const startX = from.x + (way * from.width) / 2
  const endX = to.x - way * (to.width / 2 + 3)
  const bend = (endX - startX) / 2
  const startY = from.y + lane
  const endY = to.y + lane
  return `M${startX} ${startY}C${startX + bend} ${startY} ${endX - bend} ${endY} ${endX} ${endY}M${endX - arrow * way} ${endY - 4}L${endX} ${endY}L${endX - arrow * way} ${endY + 4}`
}

function boxOf(node: TreeNode, place: Point): Box {
  return { ...place, width: nodeSize.width, height: nodeSize.height, id: node.id }
}

function centerBox(layout: TreeLayout, place: Point): Box {
  return { ...place, width: centerWidth, height: layout.center.height, id: centerId }
}

export function linePaths(edge: TreeEdge, from: Box, to: Box, isUpright: boolean): { key: string; flow: number | null; path: string }[] {
  if (edge.flows.length > parallelLimit) return [{ key: edge.id, flow: null, path: curve(from, to, 0, isUpright, edge.via) }]
  return edge.flows.map((flow, index) => {
    const lane = (index - (edge.flows.length - 1) / 2) * laneGap
    return { key: `${edge.id}#${flow}`, flow, path: curve(from, to, lane, isUpright, edge.via) }
  })
}

export function treeBoxes(layout: TreeLayout, placeOf: (id: string, base: Point) => Point): Map<string, Box> {
  const boxes = new Map([[centerId, centerBox(layout, placeOf(centerId, layout.center))]])
  for (const node of layout.nodes) boxes.set(node.id, boxOf(node, placeOf(node.id, node)))
  return boxes
}

export function treeLines(layout: TreeLayout, placeOf: (id: string, base: Point) => Point, isReference: (edge: TreeEdge) => boolean): TreeLine[] {
  const boxes = treeBoxes(layout, placeOf)
  return layout.edges.flatMap((edge): TreeLine[] => {
    const from = boxes.get(edge.from)
    const to = boxes.get(edge.to)
    if (!from || !to) return []
    const dashed = edge.isUpward || isReference(edge)
    return linePaths(edge, from, to, layout.isUpright).map(({ key, flow, path }) => {
      const color = flow === null ? manyFlowsColor : flowColor(flow)
      return { key, edge: edge.id, node: edge.node, flow, path, color, dashed }
    })
  })
}

export function pathToCenter(layout: TreeLayout, start: string | null): Set<string> {
  const path = new Set<string>()
  const node = layout.nodes.find((item) => item.id === start)
  if (!node) return path
  const isCaller = node.side === 'in'
  const seen = new Set([node.id])
  const pending = [node.id]
  while (pending.length > 0) {
    const id = pending.pop() as string
    for (const edge of layout.edges) {
      const [near, far] = isCaller ? [edge.from, edge.to] : [edge.to, edge.from]
      if (near !== id || edge.isUpward) continue
      path.add(edge.id)
      if (far === centerId || seen.has(far)) continue
      seen.add(far)
      pending.push(far)
    }
  }
  return path
}
