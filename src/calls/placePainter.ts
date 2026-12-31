import { linePaths, type Box } from './treeLines'
import type { TreeLayout } from './treeModel'

const closeEnough = 0.3

function linesOf(stage: HTMLElement): Map<string, Map<string, Element>> {
  const lines = new Map<string, Map<string, Element>>()
  for (const path of stage.querySelectorAll<SVGPathElement>('[data-line]')) {
    const edge = path.dataset.edge ?? ''
    const paths = lines.get(edge) ?? new Map<string, Element>()
    lines.set(edge, paths.set(path.dataset.line ?? '', path))
  }
  return lines
}

function nodesOf(stage: HTMLElement): Map<string, HTMLElement> {
  const elements = [...stage.querySelectorAll<HTMLElement>('[data-node]')]
  return new Map(elements.map((element) => [element.dataset.node ?? '', element]))
}

export class PlacePainter {
  readonly shown: Map<string, Box>
  private readonly elements: Map<string, HTMLElement>
  private readonly lines: Map<string, Map<string, Element>>

  constructor(
    stage: HTMLElement,
    private readonly layout: TreeLayout,
    places: ReadonlyMap<string, Box>,
    private readonly onPaint: (changed: ReadonlySet<string>, shown: ReadonlyMap<string, Box>) => void
  ) {
    this.shown = new Map(places)
    this.elements = nodesOf(stage)
    this.lines = linesOf(stage)
  }

  holds(id: string): boolean {
    return this.elements.get(id)?.isConnected === true
  }

  paint(changed: ReadonlySet<string>): void {
    for (const id of changed) {
      const box = this.shown.get(id) as Box
      const element = this.elements.get(id)
      if (element) element.style.transform = `translate(${box.x - box.width / 2}px, ${box.y - box.height / 2}px)`
    }
    for (const edge of this.layout.edges) {
      if (!changed.has(edge.from) && !changed.has(edge.to)) continue
      const from = this.shown.get(edge.from)
      const to = this.shown.get(edge.to)
      if (!from || !to) continue
      for (const { key, path } of linePaths(edge, from, to, this.layout.isUpright)) this.lines.get(edge.id)?.get(key)?.setAttribute('d', path)
    }
    this.onPaint(changed, this.shown)
  }

  approach(targets: ReadonlyMap<string, Box>, part: number): boolean {
    const changed = new Set<string>()
    let isMoving = false
    for (const [id, target] of targets) {
      const box = this.shown.get(id)
      if (!box || (box.x === target.x && box.y === target.y)) continue
      const x = box.x + (target.x - box.x) * part
      const y = box.y + (target.y - box.y) * part
      const isClose = part === 1 || Math.hypot(target.x - x, target.y - y) < closeEnough
      this.shown.set(id, isClose ? target : { ...target, x, y })
      changed.add(id)
      if (!isClose) isMoving = true
    }
    if (changed.size > 0) this.paint(changed)
    return isMoving
  }
}
