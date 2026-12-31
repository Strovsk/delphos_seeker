import type { CallFlow, FileCalls } from './callTreeTypes'

export type Side = 'in' | 'out'

export interface TreeLink {
  call: number
  flows: number[]
}

export interface Neighbour {
  file: string
  functions: number[]
  flows: number[]
  links: TreeLink[]
}

export interface CallGraph {
  data: FileCalls
  flows: CallFlow[]
  incoming: number[][]
  outgoing: number[][]
  flowsOfCall: number[][]
  targets: number[]
}

const kindOrder = ['page', 'route', 'command', 'job', 'app', 'server', 'layout', 'unknown', 'test']

export const testKind = 'test'

function rankOf(flow: CallFlow): number {
  const rank = kindOrder.indexOf(flow.kind)
  return rank < 0 ? kindOrder.length : rank
}

export function hasTests(data: FileCalls): boolean {
  return data.flows.some((flow) => flow.kind === testKind)
}

export function onlyTests(data: FileCalls): boolean {
  return data.flows.length > 0 && data.flows.every((flow) => flow.kind === testKind)
}

export function callGraph(data: FileCalls, withTests: boolean): CallGraph {
  const shown = data.flows.filter((flow) => withTests || flow.kind !== testKind)
  const flows = shown.sort((one, other) => rankOf(one) - rankOf(other) || one.label.localeCompare(other.label))
  const incoming: number[][] = data.functions.map(() => [])
  const outgoing: number[][] = data.functions.map(() => [])
  const flowsOfCall: number[][] = data.calls.map(() => [])
  flows.forEach((flow, index) => flow.calls.forEach((call) => flowsOfCall[call].push(index)))
  data.calls.forEach((call, index) => {
    if (flowsOfCall[index].length === 0) return
    incoming[call.to].push(index)
    outgoing[call.from].push(index)
  })
  const targets = [...new Set(flows.flatMap((flow) => flow.targets))]
  return { data, flows, incoming, outgoing, flowsOfCall, targets }
}

function nextCalls(graph: CallGraph, side: Side, id: number): number[] {
  return side === 'in' ? graph.incoming[id] : graph.outgoing[id]
}

function otherEnd(graph: CallGraph, side: Side, call: number): number {
  const { from, to } = graph.data.calls[call]
  return side === 'in' ? from : to
}

function union(one: number[], other: number[]): number[] {
  return [...new Set([...one, ...other])].sort((a, b) => a - b)
}

export function insideFile(graph: CallGraph, side: Side, starts: number[], flows: Set<number>): number[] {
  const seen = new Set(starts)
  const pending = [...starts]
  while (pending.length > 0) {
    const id = pending.pop() as number
    for (const call of nextCalls(graph, side, id)) {
      const other = otherEnd(graph, side, call)
      const isSameFile = graph.data.functions[other].file === graph.data.functions[id].file
      const isInFlow = graph.flowsOfCall[call].some((flow) => flows.has(flow))
      if (!isSameFile || !isInFlow || seen.has(other)) continue
      seen.add(other)
      pending.push(other)
    }
  }
  return [...seen]
}

export function neighboursOf(graph: CallGraph, side: Side, starts: number[], flows: number[], path: Set<number>): Neighbour[] {
  const allowed = new Set(flows)
  const reached = insideFile(graph, side, starts, allowed)
  const groups = new Map<string, Neighbour>()
  for (const id of reached) {
    for (const call of nextCalls(graph, side, id)) {
      const other = otherEnd(graph, side, call)
      const { file } = graph.data.functions[other]
      if (file === graph.data.functions[id].file || path.has(other)) continue
      const shared = graph.flowsOfCall[call].filter((flow) => allowed.has(flow))
      if (shared.length === 0) continue
      const group = groups.get(file) ?? { file, functions: [], flows: [], links: [] }
      group.functions = union(group.functions, [other])
      group.flows = union(group.flows, shared)
      group.links.push({ call, flows: shared })
      groups.set(file, group)
    }
  }
  return [...groups.values()]
}

export function entryLabels(graph: CallGraph, functions: number[], flows: number[]): string[] {
  const own = new Set(insideFile(graph, 'in', functions, new Set(flows)))
  const labels = flows
    .map((index) => graph.flows[index])
    .filter((flow) => flow.kind !== 'unknown' && flow.kind !== testKind && flow.roots.some((root) => own.has(root)))
    .map((flow) => flow.label)
  return [...new Set(labels)]
}
