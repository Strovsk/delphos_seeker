import { fileName } from './names'
import { entryLabels, type CallGraph } from './callGraph'
import { fileGraph } from './fileGraph'
import { fileTitle } from './nodeDetail'
import { centerId, type TreeLayout } from './treeModel'

type Matches = (text: string) => boolean

interface Placed {
  x: number
  y: number
}

interface Searched {
  file: string
  functions: number[]
  flows: number[]
}

function searchedText(graph: CallGraph, { file, functions, flows }: Searched): string {
  const names = functions.map((id) => graph.data.functions[id].name)
  const routes = entryLabels(graph, functions, flows)
  return [fileTitle(file), fileName(file), ...names, ...routes].join(' ')
}

export function foundNodes(graph: CallGraph, layout: TreeLayout, gone: ReadonlySet<string>, file: string, matches: Matches): string[] {
  const center = { id: centerId, file, functions: graph.targets, flows: [], x: layout.center.x, y: layout.center.y }
  const nodes = layout.nodes.filter((node) => node.hidden === 0 && !gone.has(node.id))
  const found = [center, ...nodes].filter((node) => {
    const text = searchedText(graph, node)
    return matches(text)
  })
  const byColumn = (one: Placed, other: Placed) => one.x - other.x || one.y - other.y
  const byRow = (one: Placed, other: Placed) => one.y - other.y || one.x - other.x
  return found.sort(layout.isUpright ? byRow : byColumn).map(({ id }) => id)
}

export function everyVisit(graph: CallGraph): Searched[] {
  const { visits } = fileGraph(graph, { toggled: new Map(), uncut: new Set(), allOpen: true, chosen: new Set(), kept: null, held: null })
  return [...visits.values()]
}

export function closedFiles(graph: CallGraph, layout: TreeLayout, visits: Searched[], matches: Matches): string[] {
  const shown = new Set(layout.nodes.map((node) => node.file))
  const closed = visits.filter((visit) => {
    if (shown.has(visit.file)) return false
    const text = searchedText(graph, visit)
    return matches(text)
  })
  return closed.map(({ file }) => file)
}
