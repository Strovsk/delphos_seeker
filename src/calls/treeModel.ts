import type { Neighbour, Side, TreeLink } from './callGraph'

export const nodeSize = { width: 178, height: 52, gapX: 27, gapY: 14 }
export const centerWidth = 196
export const centerId = 'center'

export const smallLevel = 6

export interface TreeNode extends Neighbour {
  id: string
  parent: string | null
  parentFile: string | null
  side: Side
  level: number
  hidden: number
  hiddenKey: string
  onlyCreated: boolean
  more: number
  open: boolean
  entries: string[]
  x: number
  y: number
}

export interface TreeEdge {
  id: string
  node: string
  from: string
  to: string
  flows: number[]
  links: TreeLink[]
  isUpward: boolean
  via: { x: number; y: number }[]
}

export interface TreeOptions {
  toggled: ReadonlyMap<string, boolean>
  uncut: ReadonlySet<string>
  allOpen: boolean
  chosen: ReadonlySet<number>
  kept: ReadonlySet<string> | null
  held: HeldPlaces | null
}

export interface HeldPlaces {
  points: ReadonlyMap<string, { x: number; y: number }>
  lanes: { key: string; y: number; height: number }[]
}

export interface TreeLayout {
  nodes: TreeNode[]
  edges: TreeEdge[]
  lanes: { name: string; y: number; height: number }[]
  isUpright: boolean
  isHeld: boolean
  places: HeldPlaces
  callers: number
  called: number
  width: number
  height: number
  center: { x: number; y: number; height: number }
}

export function centerHeight(functionCount: number): number {
  return 50 + 30 * functionCount
}
