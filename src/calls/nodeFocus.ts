import { centerId, type TreeEdge, type TreeLayout } from './treeModel'

export interface NodeFocus {
  start: string
  nodes: ReadonlySet<string>
  lines: ReadonlySet<string>
}

type Way = 'callers' | 'called'

function follow(edges: TreeEdge[], start: string, way: Way): TreeEdge[] {
  const found = new Set<TreeEdge>()
  const seen = new Set([start])
  const pending = [start]
  while (pending.length > 0) {
    const id = pending.pop()
    for (const edge of edges) {
      const [near, far] = way === 'callers' ? [edge.to, edge.from] : [edge.from, edge.to]
      if (near !== id) continue
      found.add(edge)
      if (seen.has(far)) continue
      seen.add(far)
      pending.push(far)
    }
  }
  return [...found]
}

export function nodeFocus(layout: TreeLayout, id: string | null, chosen: ReadonlySet<number>): NodeFocus | null {
  const node = layout.nodes.find((item) => item.id === id)
  if (!node) return null
  const shared = node.flows.filter((flow) => chosen.has(flow))
  const flows = shared.length > 0 ? shared : node.flows
  const nodes = new Set([centerId, node.id])
  const lines = new Set<string>()
  for (const index of flows) {
    const edges = layout.edges.filter((edge) => edge.flows.includes(index))
    for (const edge of [...follow(edges, node.id, 'callers'), ...follow(edges, node.id, 'called')]) {
      nodes.add(edge.from).add(edge.to)
      lines.add(edge.id).add(`${edge.id}#${index}`)
    }
  }
  return { start: node.id, nodes, lines }
}
