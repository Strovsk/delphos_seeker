import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import type { FileGraph } from './fileGraphTypes'
import { fileTitle } from './nodeDetail'

interface Body extends SimulationNodeDatum {
  file: string
  radius: number
  near: Set<Body>
}

interface Pull {
  source: Body
  target: Body
}

interface FieldEvents {
  onHover: (file: string | null) => void
  onPick: (file: string) => void
}

const hubLinks = 6
const margin = 60
const nameSize = 11
const nameGap = 18

export class GravityField {
  private readonly context: CanvasRenderingContext2D
  private readonly bodies: Body[]
  private readonly pulls: Pull[]
  private readonly simulation: Simulation<Body, undefined>
  private readonly ink: string
  private readonly paper: string
  private readonly observer: ResizeObserver
  private view = { x: 0, y: 0, zoom: 1 }
  private hovered: Body | null = null
  private held: { body: Body | null; x: number; y: number; hasMoved: boolean } | null = null
  private isFitted = true

  constructor(private readonly canvas: HTMLCanvasElement, graph: FileGraph, private readonly file: string | null, private readonly events: FieldEvents) {
    this.context = canvas.getContext('2d') as CanvasRenderingContext2D
    const style = getComputedStyle(document.body)
    this.ink = style.getPropertyValue('--dot-ink') || '255 255 255'
    this.paper = style.getPropertyValue('--paper') || '#000'
    this.bodies = graph.files.map((name) => ({ file: name, radius: 0, near: new Set() }))
    this.pulls = graph.links.map(([from, to]) => ({ source: this.bodies[from], target: this.bodies[to] }))
    for (const { source, target } of this.pulls) {
      source.near.add(target)
      target.near.add(source)
    }
    for (const body of this.bodies) body.radius = 3.5 + Math.sqrt(body.near.size) * 4.2
    this.simulation = forceSimulation(this.bodies)
      .force('charge', forceManyBody<Body>().strength((body) => -60 - body.near.size * 14))
      .force('link', forceLink<Body, Pull>(this.pulls).distance(62).strength(0.35))
      .force('collide', forceCollide<Body>((body) => body.radius + 7))
      .force('x', forceX(0).strength(0.05))
      .force('y', forceY(0).strength(0.09))
      .stop()
    this.simulation.tick(160)
    this.simulation.on('tick', this.draw).alpha(0.25).restart()
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(canvas)
    canvas.addEventListener('pointerdown', this.onDown)
    canvas.addEventListener('pointermove', this.onMove)
    canvas.addEventListener('pointerup', this.onUp)
    canvas.addEventListener('pointerleave', this.onLeave)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
  }

  stop(): void {
    this.simulation.stop()
    this.observer.disconnect()
    this.canvas.removeEventListener('pointerdown', this.onDown)
    this.canvas.removeEventListener('pointermove', this.onMove)
    this.canvas.removeEventListener('pointerup', this.onUp)
    this.canvas.removeEventListener('pointerleave', this.onLeave)
    this.canvas.removeEventListener('wheel', this.onWheel)
  }

  private resize = (): void => {
    const ratio = window.devicePixelRatio || 1
    this.canvas.width = this.canvas.clientWidth * ratio
    this.canvas.height = this.canvas.clientHeight * ratio
    this.draw()
  }

  private fit(): void {
    const xs = this.bodies.map(({ x = 0 }) => x)
    const ys = this.bodies.map(({ y = 0 }) => y)
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const { clientWidth, clientHeight } = this.canvas
    const zoom = Math.min(1.6, (clientWidth - margin * 2) / (right - left || 1), (clientHeight - margin * 2) / (bottom - top || 1))
    this.view = { zoom, x: clientWidth / 2 - ((left + right) / 2) * zoom, y: clientHeight / 2 - ((top + bottom) / 2) * zoom }
  }

  private draw = (): void => {
    if (this.bodies.length === 0) return
    if (this.isFitted) this.fit()
    const { context, view, hovered } = this
    const ratio = window.devicePixelRatio || 1
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight)
    context.setTransform(ratio * view.zoom, 0, 0, ratio * view.zoom, ratio * view.x, ratio * view.y)
    context.lineWidth = 1 / view.zoom
    for (const { source, target } of this.pulls) {
      const isLit = hovered === source || hovered === target
      const rest = hovered ? 0.08 : 0.26
      context.strokeStyle = `rgb(${this.ink} / ${isLit ? 0.95 : rest})`
      context.beginPath()
      context.moveTo(source.x ?? 0, source.y ?? 0)
      context.lineTo(target.x ?? 0, target.y ?? 0)
      context.stroke()
    }
    for (const body of this.bodies) this.drawBody(body)
    this.drawNames()
  }

  private drawBody(body: Body): void {
    const { context, hovered } = this
    const { x = 0, y = 0, radius } = body
    const isNear = !hovered || hovered === body || hovered.near.has(body)
    const ink = `rgb(${this.ink} / ${isNear ? 1 : 0.2})`
    const isCurrent = body.file === this.file
    context.strokeStyle = ink
    context.fillStyle = isCurrent || hovered === body ? ink : this.paper
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
    context.stroke()
    if (body.near.size >= hubLinks) {
      context.beginPath()
      context.arc(x, y, radius + 4, 0, Math.PI * 2)
      context.stroke()
    }
  }

  private drawNames(): void {
    const { context, view, hovered } = this
    const lineHeight = nameSize / view.zoom
    const taken: DOMRect[] = []
    context.font = `${lineHeight}px ui-monospace, Menlo, monospace`
    context.textAlign = 'center'
    for (const body of this.namedBodies()) {
      const { x = 0, y = 0, radius } = body
      const name = fileTitle(body.file)
      const width = context.measureText(name).width
      const place = new DOMRect(x - width / 2, y + radius + nameGap / view.zoom - lineHeight, width, lineHeight * 1.3)
      const isCovered = taken.some((other) => place.left < other.right && other.left < place.right && place.top < other.bottom && other.top < place.bottom)
      if (isCovered) continue
      taken.push(place)
      const isNear = !hovered || hovered === body || hovered.near.has(body)
      context.lineWidth = 4 / view.zoom
      context.strokeStyle = this.paper
      context.fillStyle = `rgb(${this.ink} / ${isNear ? 1 : 0.2})`
      context.strokeText(name, x, y + radius + nameGap / view.zoom)
      context.fillText(name, x, y + radius + nameGap / view.zoom)
    }
  }

  private namedBodies(): Body[] {
    const { hovered } = this
    const rankOf = (body: Body) => (body === hovered ? Infinity : body.file === this.file ? Number.MAX_VALUE : body.near.size)
    const named = this.bodies.filter((body) => rankOf(body) >= hubLinks || hovered?.near.has(body))
    return named.sort((one, other) => rankOf(other) - rankOf(one))
  }

  private bodyAt(event: PointerEvent): Body | null {
    const x = (event.offsetX - this.view.x) / this.view.zoom
    const y = (event.offsetY - this.view.y) / this.view.zoom
    return this.bodies.find((body) => Math.hypot((body.x ?? 0) - x, (body.y ?? 0) - y) < body.radius + 5) ?? null
  }

  private hover(body: Body | null): void {
    if (body === this.hovered) return
    this.hovered = body
    this.canvas.style.cursor = body ? 'pointer' : 'grab'
    this.events.onHover(body?.file ?? null)
    this.draw()
  }

  private onDown = (event: PointerEvent): void => {
    this.canvas.setPointerCapture(event.pointerId)
    this.held = { body: this.bodyAt(event), x: event.clientX, y: event.clientY, hasMoved: false }
  }

  private onMove = (event: PointerEvent): void => {
    if (!this.held) {
      this.hover(this.bodyAt(event))
      return
    }
    const dx = event.clientX - this.held.x
    const dy = event.clientY - this.held.y
    if (!this.held.hasMoved && Math.hypot(dx, dy) < 4) return
    this.isFitted = false
    this.held = { ...this.held, x: event.clientX, y: event.clientY, hasMoved: true }
    const { body } = this.held
    if (body) {
      body.fx = (event.offsetX - this.view.x) / this.view.zoom
      body.fy = (event.offsetY - this.view.y) / this.view.zoom
      this.simulation.alphaTarget(0.2).restart()
      return
    }
    this.view = { ...this.view, x: this.view.x + dx, y: this.view.y + dy }
    this.draw()
  }

  private onUp = (): void => {
    const held = this.held
    this.held = null
    this.simulation.alphaTarget(0)
    if (!held?.body) return
    held.body.fx = null
    held.body.fy = null
    if (!held.hasMoved) this.events.onPick(held.body.file)
  }

  private onLeave = (): void => this.hover(null)

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    this.isFitted = false
    const zoom = Math.max(0.2, Math.min(4, this.view.zoom * Math.exp(-event.deltaY * 0.0015)))
    const part = zoom / this.view.zoom
    this.view = { zoom, x: event.offsetX - (event.offsetX - this.view.x) * part, y: event.offsetY - (event.offsetY - this.view.y) * part }
    this.draw()
  }
}
