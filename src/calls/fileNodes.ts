import { entryLabels, type CallGraph } from './callGraph'
import { fileNodeId, type FileGraph, type FileLink, type FileVisit } from './fileGraph'
import { centerId, type TreeEdge, type TreeNode, type TreeOptions } from './treeModel'

export function restId(key: string): string {
  return `${key}>+`
}

function entriesFirst(graph: CallGraph, visits: FileVisit[]): FileVisit[] {
  const isInside = (visit: FileVisit) => Number(entryLabels(graph, visit.functions, visit.flows).length === 0)
  return [...visits].sort((one, other) => isInside(one) - isInside(other) || one.level - other.level)
}

export function cutVisits(graph: CallGraph, visits: FileVisit[], { chosen, kept }: TreeOptions, limit: number): { shown: FileVisit[]; rest: FileVisit[] } {
  const listed = entriesFirst(graph, visits)
  if (listed.length <= limit) return { shown: listed, rest: [] }
  const isParent = ({ side, flows }: FileVisit) => side === 'in' && flows.some((flow) => chosen.has(flow))
  const isShown = (visit: FileVisit, index: number) => (kept ? kept.has(visit.file) || isParent(visit) : index < limit - 1)
  const shown = listed.filter(isShown)
  return { shown, rest: listed.filter((visit) => !shown.includes(visit)) }
}

export function fileNode(graph: CallGraph, files: FileGraph, visit: FileVisit, ids: Map<string, string>): TreeNode {
  const { file, side, level, parent, functions, flows, more, open } = visit
  const near = [...files.links.values()].filter((link) => {
    const [own, other] = side === 'in' ? [link.from, link.to] : [link.to, link.from]
    return own === file && (parent === null ? !files.visits.has(other) : other === parent)
  })
  return {
    id: fileNodeId(side, file), parent: parent === null ? null : (ids.get(parent) ?? null), parentFile: parent, side, level, file, functions, flows,
    links: near.flatMap((link) => link.links), hidden: 0, hiddenKey: '', onlyCreated: false, more, open,
    entries: entryLabels(graph, functions, flows), x: 0, y: 0
  }
}

export function restNode(key: string, rest: FileVisit[], onlyCreated = false): TreeNode {
  const flows = [...new Set(rest.flatMap((visit) => visit.flows))]
  return {
    id: restId(key), parent: null, parentFile: null, side: rest[0].side, level: rest[0].level, file: '', functions: [], flows, links: [],
    hidden: rest.length, hiddenKey: key, onlyCreated, more: 0, open: false, entries: [], x: 0, y: 0
  }
}

export function fileEdges(links: Iterable<FileLink>, ids: Map<string, string>, nodes: Map<string, TreeNode>, order: Map<string, number>): TreeEdge[] {
  const edges = new Map<string, TreeEdge>()
  for (const link of links) {
    const from = ids.get(link.from) ?? centerId
    const to = ids.get(link.to) ?? centerId
    if (from === to) continue
    const id = `${from}>${to}`
    const known = edges.get(id)
    const owner = (nodes.get(from)?.level ?? 0) > (nodes.get(to)?.level ?? 0) ? from : to
    const isUpward = (order.get(from) as number) > (order.get(to) as number)
    const flows = [...new Set([...(known?.flows ?? []), ...link.flows])].sort((one, other) => one - other)
    edges.set(id, { id, node: owner, from, to, flows, links: [...(known?.links ?? []), ...link.links], isUpward, via: [] })
  }
  return [...edges.values()]
}
