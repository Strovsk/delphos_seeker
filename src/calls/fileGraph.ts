import { neighboursOf, type CallGraph, type Side, type TreeLink } from './callGraph'
import { centerId, smallLevel, type TreeOptions } from './treeModel'

export interface FileVisit {
  file: string
  side: Side
  level: number
  parent: string | null
  siblings: number
  functions: number[]
  flows: number[]
  more: number
  open: boolean
}

export interface FileLink {
  from: string
  to: string
  flows: number[]
  links: TreeLink[]
}

export interface FileGraph {
  visits: Map<string, FileVisit>
  links: Map<string, FileLink>
  callers: number
  called: number
}

const nothing: Set<number> = new Set()
const fewFlows = 12

export function fileNodeId(side: Side, file: string): string {
  return `file:${side}>${file}`
}

function merged(one: number[], other: number[]): number[] {
  return [...new Set([...one, ...other])].sort((a, b) => a - b)
}

function chainFlows(graph: CallGraph, side: Side, { chosen }: TreeOptions): number[] {
  if (side === 'out') return []
  if (graph.flows.length <= fewFlows) return graph.flows.map((_flow, index) => index)
  return [...chosen]
}

function visitSide(graph: CallGraph, side: Side, center: FileVisit, options: TreeOptions): Map<string, FileVisit> {
  const visits = new Map([[center.file, center]])
  const pending = [center]
  const chain = chainFlows(graph, side, options)
  const isInChain = ({ flows }: { flows: number[] }) => flows.some((flow) => chain.includes(flow))
  while (pending.length > 0) {
    const visit = pending.shift() as FileVisit
    const next = neighboursOf(graph, side, visit.functions, visit.flows, nothing).filter((item) => item.file !== center.file)
    const isSmall = visit.level < 2 && visit.siblings <= smallLevel && next.length <= smallLevel
    const opensAlone = visit === center || options.allOpen || isSmall
    visit.open = next.length > 0 && (options.toggled.get(fileNodeId(side, visit.file)) ?? opensAlone)
    const added = visit.open ? next : next.filter(isInChain)
    for (const item of added) {
      const known = visits.get(item.file)
      if (!known) {
        const found = { file: item.file, side, level: visit.level + 1, parent: visit === center ? null : visit.file, siblings: next.length, functions: item.functions, flows: item.flows, more: 0, open: false }
        visits.set(item.file, found)
        pending.push(found)
        continue
      }
      const functions = merged(known.functions, item.functions)
      const flows = merged(known.flows, item.flows)
      const hasGrown = functions.length > known.functions.length || flows.length > known.flows.length
      if (!hasGrown) continue
      Object.assign(known, { functions, flows })
      if (!pending.includes(known)) pending.push(known)
    }
  }
  return visits
}

function addLink(links: Map<string, FileLink>, from: string, to: string, flows: number[], calls: TreeLink[]): void {
  const key = `${from}>${to}`
  const link = links.get(key) ?? { from, to, flows: [], links: [] }
  const known = new Set(link.links.map(({ call }) => call))
  link.flows = merged(link.flows, flows)
  link.links = [...link.links, ...calls.filter(({ call }) => !known.has(call))]
  links.set(key, link)
}

export function fileGraph(graph: CallGraph, options: TreeOptions): FileGraph {
  const file = graph.targets.length > 0 ? graph.data.functions[graph.targets[0]].file : centerId
  const flows = graph.flows.map((_flow, index) => index)
  const sides = (['in', 'out'] as const).map((side) => {
    const center: FileVisit = { file, side, level: 0, parent: null, siblings: 0, functions: graph.targets, flows, more: 0, open: true }
    return { side, visits: visitSide(graph, side, center, options) }
  })
  const visits = new Map<string, FileVisit>()
  for (const { visits: found } of sides) {
    for (const visit of found.values()) {
      const known = visits.get(visit.file)
      if (!known || visit.level < known.level) visits.set(visit.file, visit)
    }
  }
  const links = new Map<string, FileLink>()
  const [callers, called] = sides.map(({ side, visits: found }) => {
    let count = 0
    for (const visit of found.values()) {
      const next = neighboursOf(graph, side, visit.functions, visit.flows, nothing)
      const isShown = (item: { file: string }) => visits.has(item.file)
      for (const item of next.filter(isShown)) {
        const [from, to] = side === 'in' ? [item.file, visit.file] : [visit.file, item.file]
        addLink(links, from, to, item.flows, item.links)
      }
      const hidden = next.filter((item) => !isShown(item)).length
      visit.more = visit.open ? next.length : hidden
      if (visit.level === 0) count = next.length
    }
    return count
  })
  visits.delete(file)
  return { visits, links, callers, called }
}
