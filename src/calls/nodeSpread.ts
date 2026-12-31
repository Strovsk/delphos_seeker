import type { Box } from './treeLines'
import { nodeSize, type TreeLayout } from './treeModel'

export interface Spread {
  nodes: ReadonlySet<string>
  start: string
}

const normalRoom = { x: 12, y: 8 }
const tolerance = 0.01
const orderedRounds = 25
const mostRounds = 150

function sideOf(value: number, reference: number): number {
  return value < reference ? -1 : 1
}

class SpreadField {
  private readonly bases: Box[]
  private readonly x: Float64Array
  private readonly y: Float64Array
  private readonly isWide: boolean[]
  private readonly wideRoom: { x: number; y: number }

  constructor(boxes: Box[], private readonly start: Box, spread: Spread, private readonly fixedCount: number, private readonly hasLanes: boolean) {
    this.bases = boxes
    this.x = Float64Array.from(boxes, (box) => box.x)
    this.y = Float64Array.from(boxes, (box) => box.y)
    this.isWide = boxes.map((box) => spread.nodes.has(box.id))
    this.wideRoom = { x: nodeSize.gapX * 2, y: hasLanes ? normalRoom.y : nodeSize.gapY * 2 }
  }

  settle(): Map<string, Box> {
    let round = 0
    while (round < mostRounds && this.separateAll(round < orderedRounds)) round += 1
    return new Map(this.bases.map((base, index) => [base.id, { ...base, x: this.x[index], y: this.y[index] }]))
  }

  private separateAll(keepsOrder: boolean): boolean {
    let isMoving = false
    for (let far = this.fixedCount; far < this.bases.length; far += 1) {
      for (let near = 0; near < far; near += 1) if (this.separate(near, far, keepsOrder)) isMoving = true
    }
    return isMoving
  }

  private separate(near: number, far: number, keepsOrder: boolean): boolean {
    const one = this.bases[near]
    const other = this.bases[far]
    const room = this.isWide[near] || this.isWide[far] ? this.wideRoom : normalRoom
    const reachX = (one.width + other.width) / 2 + room.x
    if (Math.abs(this.x[far] - this.x[near]) >= reachX - tolerance) return false
    const reachY = (one.height + other.height) / 2 + room.y
    if (Math.abs(this.y[far] - this.y[near]) >= reachY - tolerance) return false
    const gapX = Math.abs(other.x - one.x) - (one.width + other.width) / 2
    const gapY = Math.abs(other.y - one.y) - (one.height + other.height) / 2
    const from = keepsOrder ? one : this.start
    if (this.hasLanes || gapX >= gapY) this.x[far] = this.x[near] + sideOf(other.x, from.x) * reachX
    else this.y[far] = this.y[near] + sideOf(other.y, from.y) * reachY
    return true
  }
}

export function nodeSpread(layout: TreeLayout, settled: Map<string, Box>, spread: Spread | null, held: string[]): Map<string, Box> {
  const start = spread && settled.get(spread.start)
  if (!start) return settled
  const fixedIds = new Set([...held, spread.start])
  const fixed = [...settled.values()].filter(({ id }) => fixedIds.has(id))
  const others = [...settled.values()].filter(({ id }) => !fixedIds.has(id))
  const distanceOf = ({ x, y }: Box) => Math.hypot(x - start.x, y - start.y)
  others.sort((one, other) => distanceOf(one) - distanceOf(other))
  const field = new SpreadField([...fixed, ...others], start, spread, fixed.length, layout.lanes.length > 0)
  return field.settle()
}
