import { entryLabels, insideFile, neighboursOf, type CallGraph, type Side } from './callGraph'
import { sharesFlow } from './treeHighlight'
import { centerId, type TreeNode } from './treeModel'

export interface NodeFacts {
  file: string
  functions: number[]
  routes: number[]
  isEntry: boolean
  callers: number
  called: number
}

const nothing: Set<number> = new Set()

function filesAround(graph: CallGraph, side: Side, functions: number[], flows: number[]): number {
  return neighboursOf(graph, side, functions, flows, nothing).length
}

export function nodeFacts(graph: CallGraph, file: string, node: TreeNode | null): NodeFacts {
  const functions = node ? node.functions : graph.targets
  const flows = node ? node.flows : graph.flows.map((_flow, index) => index)
  const own = new Set(insideFile(graph, 'in', functions, new Set(flows)))
  const startsHere = (flow: number) => graph.flows[flow].roots.some((root) => own.has(root))
  const known = flows.filter((flow) => graph.flows[flow].kind !== 'unknown')
  const starting = known.filter(startsHere)
  const passing = known.filter((flow) => !startsHere(flow))
  const subject = node ? node.file : file
  return {
    file: subject,
    functions,
    routes: [...starting, ...passing],
    isEntry: entryLabels(graph, functions, flows).length > 0,
    callers: filesAround(graph, 'in', functions, flows),
    called: filesAround(graph, 'out', functions, flows)
  }
}

export function pickedNode(nodes: TreeNode[], picked: string | null, chosen: ReadonlySet<number>): TreeNode | null {
  if (picked === centerId) return null
  const pickedOne = nodes.find((node) => node.id === picked && node.file !== '')
  const first = nodes.find((node) => node.links.length > 0 && sharesFlow(chosen, node.flows))
  return pickedOne ?? first ?? null
}
