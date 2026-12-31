import { DotLayer } from './dotLayer'
import { ZoomGlow } from './zoomGlow'

export interface Attractor {
  id: string
  x: number
  y: number
  halfWidth: number
  halfHeight: number
  pull: number
}

export interface StageView {
  x: number
  y: number
  zoom: number
}

const restFrames = 4

export class DotField {
  private readonly context: CanvasRenderingContext2D | null
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  private readonly last = new Map<string, { x: number; y: number; speed: number }>()
  private readonly dots = new DotLayer()
  private readonly glow = new ZoomGlow()
  private width = 0
  private height = 0
  private ratio = 1
  private frame = 0
  private quiet = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly attractors: () => Attractor[],
    private readonly view: () => StageView
  ) {
    this.context = canvas.getContext('2d')
  }

  resize(): void {
    this.ratio = window.devicePixelRatio || 1
    this.width = this.canvas.clientWidth
    this.height = this.canvas.clientHeight
    this.canvas.width = Math.round(this.width * this.ratio)
    this.canvas.height = Math.round(this.height * this.ratio)
    this.wake()
  }

  wake(): void {
    this.quiet = 0
    if (this.frame === 0) this.frame = requestAnimationFrame(this.advance)
  }

  focus(x: number, y: number): void {
    this.glow.focus(x, y)
  }

  runAfterCamera(): void {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.wake()
  }

  stop(): void {
    cancelAnimationFrame(this.frame)
  }

  private advance = (): void => {
    this.frame = 0
    if (!this.context || this.width === 0) return
    const view = this.view()
    const nodes = this.attractors().map((node) => ({ node, speed: this.speedOf(node) }))
    const isGlowing = !this.calm && this.glow.follow(view)
    const scene = { view, width: this.width, height: this.height, nodes, glow: this.glow, isCalm: this.calm }
    this.context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    this.context.clearRect(0, 0, this.width, this.height)
    const isSettling = this.dots.draw(this.context, scene)
    const isMoving = isSettling || isGlowing || nodes.some(({ speed }) => speed > 0)
    this.quiet = isMoving ? 0 : this.quiet + 1
    if (this.quiet < restFrames && !this.calm) this.frame = requestAnimationFrame(this.advance)
  }

  private speedOf(node: Attractor): number {
    const known = this.last.get(node.id)
    if (!known) {
      this.last.set(node.id, { x: node.x, y: node.y, speed: 0 })
      return 0
    }
    const step = Math.min(1, Math.hypot(node.x - known.x, node.y - known.y) / 9)
    const speed = Math.max(step, known.speed * 0.86)
    known.x = node.x
    known.y = node.y
    known.speed = speed < 0.02 ? 0 : speed
    return known.speed
  }
}
