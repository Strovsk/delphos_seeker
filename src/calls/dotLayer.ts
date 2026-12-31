import type { Attractor, StageView } from './dotField'
import type { ZoomGlow } from './zoomGlow'

interface MovingDot {
  x: number
  y: number
  speedX: number
  speedY: number
}

interface Force {
  x: number
  y: number
  near: number
}

interface Grid {
  firstColumn: number
  lastColumn: number
  firstRow: number
  lastRow: number
}

export interface DotScene {
  view: StageView
  width: number
  height: number
  nodes: { node: Attractor; speed: number }[]
  glow: ZoomGlow
  isCalm: boolean
}

const reach = 112
const longestShift = 14
const tones = 5
const gap = 38
const gone = 13
const whole = 24
const levels = 4
const shades = 60

function contains(grid: Grid, column: number, row: number): boolean {
  return column >= grid.firstColumn && column <= grid.lastColumn && row >= grid.firstRow && row <= grid.lastRow
}

function levelOf(column: number, row: number): number {
  let level = 0
  while (level < levels - 1 && column % 2 ** (level + 1) === 0 && row % 2 ** (level + 1) === 0) level += 1
  return level
}

function presenceOf(level: number, zoom: number): number {
  if (level === levels - 1) return 1
  const part = Math.max(0, Math.min(1, (gap * 2 ** level * zoom - gone) / (whole - gone)))
  return part * part * (3 - 2 * part)
}

export class DotLayer {
  private readonly ink = getComputedStyle(document.body).getPropertyValue('--dot-ink') || '255 255 255'
  private readonly dots = new Map<string, MovingDot>()
  private shown: Grid | null = null

  draw(context: CanvasRenderingContext2D, scene: DotScene): boolean {
    const { view, width, height, glow } = scene
    const spacing = gap * view.zoom
    const forces = this.forces(scene)
    const grid: Grid = {
      firstColumn: Math.floor(-view.x / spacing) - 1,
      lastColumn: Math.ceil((width - view.x) / spacing),
      firstRow: Math.floor(-view.y / spacing) - 1,
      lastRow: Math.ceil((height - view.y) / spacing)
    }
    const groups: number[][] = Array.from({ length: shades + 1 }, () => [])
    const presences = Array.from({ length: levels }, (_level, index) => presenceOf(index, view.zoom))
    let settling = false
    for (let row = grid.firstRow; row <= grid.lastRow; row += 1) {
      for (let column = grid.firstColumn; column <= grid.lastColumn; column += 1) {
        const level = levelOf(column, row)
        if (presences[level] === 0) continue
        const key = `${column},${row}`
        const force = forces.get(key)
        const isArriving = this.shown !== null && !contains(this.shown, column, row)
        const shifted = this.shift(key, force, isArriving, scene.isCalm)
        if (shifted?.settling) settling = true
        const x = ((column + 0.5) * gap + (shifted?.dot.x ?? 0)) * view.zoom + view.x
        const y = ((row + 0.5) * gap + (shifted?.dot.y ?? 0)) * view.zoom + view.y
        const tone = force ? Math.min(tones - 1, 1 + Math.floor(force.near * 4)) : 0
        const opacity = Math.min(1, 0.17 + tone * 0.09 + glow.at(x, y)) * presences[level]
        groups[Math.ceil(opacity * shades)].push(x, y)
      }
    }
    this.shown = grid
    const radius = 0.72 * Math.max(0.85, Math.min(1.5, view.zoom))
    groups.forEach((group, index) => this.paint(context, group, radius, index / shades))
    return settling
  }

  private forces({ view, width, height, nodes }: DotScene): Map<string, Force> {
    const left = -view.x / view.zoom
    const top = -view.y / view.zoom
    const right = left + width / view.zoom
    const bottom = top + height / view.zoom
    const forces = new Map<string, Force>()
    for (const { node, speed } of nodes) {
      const reachX = node.halfWidth + reach
      const reachY = node.halfHeight + reach
      const isOutside = node.x + reachX < left || node.x - reachX > right || node.y + reachY < top || node.y - reachY > bottom
      if (isOutside) continue
      const firstColumn = Math.ceil(Math.max(left, node.x - reachX) / gap - 0.5)
      const lastColumn = Math.floor(Math.min(right, node.x + reachX) / gap - 0.5)
      const firstRow = Math.ceil(Math.max(top, node.y - reachY) / gap - 0.5)
      const lastRow = Math.floor(Math.min(bottom, node.y + reachY) / gap - 0.5)
      for (let row = firstRow; row <= lastRow; row += 1) {
        for (let column = firstColumn; column <= lastColumn; column += 1) this.pull(forces, node, speed, column, row)
      }
    }
    return forces
  }

  private pull(forces: Map<string, Force>, node: Attractor, speed: number, column: number, row: number): void {
    const dx = (column + 0.5) * gap - node.x
    const dy = (row + 0.5) * gap - node.y
    const outX = Math.max(0, Math.abs(dx) - node.halfWidth)
    const outY = Math.max(0, Math.abs(dy) - node.halfHeight)
    const distance = Math.hypot(outX, outY)
    if (distance > reach) return
    const near = (1 - distance / reach) ** 2
    const awayX = outX ? Math.sign(dx) * outX : dx * 0.2
    const awayY = outY ? Math.sign(dy) * outY : dy * 0.2
    const length = Math.hypot(awayX, awayY) || 1
    const attraction = -Math.min(13, Math.max(0, distance - 3)) * (1 - speed)
    const strength = near * node.pull * (attraction + 16 * speed)
    const key = `${column},${row}`
    const force = forces.get(key) ?? { x: 0, y: 0, near: 0 }
    force.x += (awayX / length) * strength
    force.y += (awayY / length) * strength
    force.near = Math.max(force.near, near)
    forces.set(key, force)
  }

  private shift(key: string, force: Force | undefined, isArriving: boolean, isCalm: boolean): { dot: MovingDot; settling: boolean } | null {
    const known = this.dots.get(key)
    if (!force && !known) return null
    const length = Math.hypot(force?.x ?? 0, force?.y ?? 0)
    const scale = length > longestShift ? longestShift / length : 1
    const targetX = (force?.x ?? 0) * scale
    const targetY = (force?.y ?? 0) * scale
    const start = isArriving ? { x: targetX, y: targetY } : { x: 0, y: 0 }
    const dot = known ?? { ...start, speedX: 0, speedY: 0 }
    this.dots.set(key, dot)
    if (isCalm) {
      dot.x = targetX
      dot.y = targetY
      return { dot, settling: false }
    }
    dot.speedX = (dot.speedX + (targetX - dot.x) * 0.09) * 0.78
    dot.speedY = (dot.speedY + (targetY - dot.y) * 0.09) * 0.78
    dot.x += dot.speedX
    dot.y += dot.speedY
    const energy = Math.abs(dot.speedX) + Math.abs(dot.speedY) + (Math.abs(targetX - dot.x) + Math.abs(targetY - dot.y)) * 0.2
    const settling = energy > 0.03
    if (!force && !settling) this.dots.delete(key)
    return { dot, settling }
  }

  private paint(context: CanvasRenderingContext2D, group: number[], radius: number, opacity: number): void {
    if (group.length === 0) return
    context.fillStyle = `rgb(${this.ink} / ${opacity})`
    context.beginPath()
    for (let index = 0; index < group.length; index += 2) {
      context.moveTo(group[index] + radius, group[index + 1])
      context.arc(group[index], group[index + 1], radius, 0, Math.PI * 2)
    }
    context.fill()
  }
}
