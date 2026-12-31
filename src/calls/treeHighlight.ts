import type { NodeFocus } from './nodeFocus'
import type { TreeLayout } from './treeModel'

export function sharesFlow(chosen: ReadonlySet<number>, flows: number[]): boolean {
  return chosen.size === 0 || flows.some((flow) => chosen.has(flow))
}

export function outsideNodes(layout: TreeLayout, chosen: ReadonlySet<number>, focus: NodeFocus | null): Set<string> {
  const isOutside = ({ id, flows }: { id: string; flows: number[] }) => (focus ? !focus.nodes.has(id) : !sharesFlow(chosen, flows))
  const outside = layout.nodes.filter(isOutside)
  return new Set(outside.map(({ id }) => id))
}

export function outsideEdges(layout: TreeLayout, chosen: ReadonlySet<number>, nodes: ReadonlySet<string>): Set<string> {
  const outside = layout.edges.filter(({ from, to, flows }) => nodes.has(from) || nodes.has(to) || !sharesFlow(chosen, flows))
  return new Set(outside.map(({ id }) => id))
}
