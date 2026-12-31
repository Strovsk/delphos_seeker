import type { CallModule } from './callTreeTypes'
import { t } from './texts'
import type { CallGraph } from './callGraph'
import { fileGraph, fileNodeId, type FileGraph, type FileVisit } from './fileGraph'
import { fileEdges, fileNode, cutVisits, restId, restNode } from './fileNodes'
import { heldLanes } from './heldPlaces'
import { lanePlaces } from './lanePlaces'
import { laneRoleOf, type LaneRole } from './laneRoles'
import { centerHeight, centerId, type TreeLayout, type TreeOptions } from './treeModel'

const shownPerLane = 16
const labelRoom = 150
const padding = 24

interface LaneFiles {
  key: string
  order: number
  names: string[]
  visits: FileVisit[]
  hasCenter: boolean
}

type LaneOf = (visit: FileVisit | null) => LaneRole

function lanesByLevel(visit: FileVisit | null): LaneRole {
  if (!visit) return { order: 0, name: '' }
  return { order: visit.side === 'in' ? -visit.level : visit.level, name: '' }
}

function lanesByRole(graph: CallGraph, files: FileGraph, module: CallModule): LaneOf {
  const roleOf = (functions: number[]) => laneRoleOf(functions.map((id) => graph.data.functions[id]), module)
  const centerRole = roleOf(graph.targets)
  const roles = new Map([...files.visits.values()].map((visit) => [visit.file, roleOf(visit.functions)]))
  const callersOf = (file: string | null) => [...files.links.values()].filter((link) => (file === null ? !roles.has(link.to) : link.to === file))
  const withoutRole = (file: string | null): LaneRole => {
    const orders = callersOf(file).map(({ from }) => (roles.has(from) ? roles.get(from)?.order : centerRole?.order) ?? -1)
    return { order: Math.max(0, ...orders) + 0.5, name: t('lane-untyped') }
  }
  return (visit) => (visit ? roles.get(visit.file) : centerRole) ?? withoutRole(visit ? visit.file : null)
}

function groupLanes(files: FileGraph, laneOf: LaneOf): LaneFiles[] {
  const lanes = new Map<number, LaneFiles>()
  for (const visit of [null, ...files.visits.values()]) {
    const { order, name } = laneOf(visit)
    const lane = lanes.get(order) ?? { key: `lane:${order}`, order, names: [], visits: [], hasCenter: false }
    if (name && !lane.names.includes(name)) lane.names.push(name)
    if (visit) lane.visits.push(visit)
    else lane.hasCenter = true
    lanes.set(order, lane)
  }
  return [...lanes.values()].sort((one, other) => one.order - other.order)
}

function cutLane(graph: CallGraph, lane: LaneFiles, options: TreeOptions): { shown: FileVisit[]; rest: FileVisit[] } {
  return cutVisits(graph, lane.visits, options, options.uncut.has(lane.key) ? Infinity : shownPerLane)
}

export function laneLayout(graph: CallGraph, functionCount: number, options: TreeOptions, module: CallModule | null): TreeLayout {
  const files = fileGraph(graph, options)
  const lanes = groupLanes(files, module ? lanesByRole(graph, files, module) : lanesByLevel)
  const cuts = lanes.map((lane) => ({ lane, ...cutLane(graph, lane, options) }))
  const ids = new Map<string, string>()
  for (const { lane, shown, rest } of cuts) {
    shown.forEach(({ side, file }) => ids.set(file, fileNodeId(side, file)))
    rest.forEach(({ file }) => ids.set(file, restId(lane.key)))
  }
  const drawn = cuts.map(({ lane, shown, rest }) => {
    const nodes = shown.map((visit) => fileNode(graph, files, visit, ids))
    if (rest.length > 0) nodes.push(restNode(lane.key, rest))
    const nodeIds = nodes.map(({ id }) => id)
    return { key: lane.key, names: lane.names, nodes, ids: lane.hasCenter ? [centerId, ...nodeIds] : nodeIds }
  })
  const nodes = drawn.flatMap((lane) => lane.nodes).sort((one, other) => one.level - other.level)
  const laneOrder = new Map(drawn.flatMap((lane, index) => lane.ids.map((id) => [id, index] as const)))
  const edges = fileEdges(files.links.values(), ids, new Map(nodes.map((node) => [node.id, node])), laneOrder)
  const ownHeight = centerHeight(functionCount)
  const { points, lanes: placed, height } = options.held ? heldLanes(drawn, edges, ownHeight, options.held) : lanePlaces(drawn, edges, ownHeight)
  const xs = [...points.values()].map((point) => point.x)
  const reach = 100
  const room = module ? labelRoom : padding
  const left = Math.min(...xs) - reach - room
  for (const node of nodes) {
    const point = points.get(node.id) as { x: number; y: number }
    Object.assign(node, { x: point.x - left, y: point.y })
  }
  const middle = points.get(centerId) as { x: number; y: number }
  const width = Math.max(...xs) + reach + padding - left
  return {
    nodes, edges, lanes: module ? placed : [], isUpright: true, isHeld: false, places: { points, lanes: placed }, callers: files.callers, called: files.called, width, height,
    center: { x: middle.x - left, y: middle.y, height: ownHeight }
  }
}
