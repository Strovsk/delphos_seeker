import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DotField, type Attractor, type StageView } from './dotField'
import type { TreeLayout } from './treeModel'
import { useCameraGlide } from './useCameraGlide'
import { useStageInput } from './useStageInput'

const minimumZoom = 0.25
const maximumZoom = 4
const buttonStep = 1.25
const readableZoom = 0.7
const toolsHeight = 50
const labelLeft = 12

interface CameraOptions {
  layout: TreeLayout
  attractors: Attractor[]
  onUndo: () => void
  onRedo: () => void
  onTap: () => void
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

function centered(size: number, available: number, anchor: number, zoom: number): number {
  const scaled = size * zoom
  if (scaled <= available + 12) return (available - scaled) / 2
  return Math.max(available - scaled, Math.min(0, available / 2 - anchor * zoom))
}

const lineGrowth = 0.45

export function useTreeCamera(stage: React.RefObject<HTMLDivElement | null>, { layout, attractors, onUndo, onRedo, onTap }: CameraOptions) {
  const world = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const view = useRef<StageView>({ x: 0, y: 0, zoom: 1 })
  const lineThickness = useRef('')
  const touched = useRef(false)
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const field = useRef<DotField | null>(null)
  const size = useRef(layout)
  const pulls = useRef(attractors)
  const [percent, setPercent] = useState(100)
  size.current = layout
  pulls.current = attractors

  const draw = useCallback((next: StageView) => {
    view.current = next
    if (world.current) {
      world.current.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.zoom})`
      const thickness = (next.zoom ** (lineGrowth - 1)).toFixed(2)
      if (thickness !== lineThickness.current) world.current.style.setProperty('--line-thickness', thickness)
      lineThickness.current = thickness
    }
    if (labels.current) {
      labels.current.style.transform = `translateX(${(labelLeft - next.x) / next.zoom}px)`
      labels.current.style.setProperty('--label-scale', String(1 / next.zoom))
    }
    field.current?.wake()
  }, [])

  const { target, glideTo, stopGlide } = useCameraGlide(stage, view, draw)

  const look = useCallback((next: StageView, isSmooth = false) => {
    const box = stage.current
    if (!box) return
    const x = clamp(next.x, 80 - size.current.width * next.zoom, box.clientWidth - 80)
    const y = clamp(next.y, 60 - size.current.height * next.zoom, box.clientHeight - 60)
    const bounded = { x, y, zoom: next.zoom }
    setPercent(Math.round(next.zoom * 100))
    if (isSmooth) {
      glideTo(bounded)
      field.current?.runAfterCamera()
      return
    }
    stopGlide()
    draw(bounded)
  }, [stage, draw, glideTo, stopGlide])

  const zoomTo = useCallback(
    (wanted: number, at?: { clientX: number; clientY: number }) => {
      const box = stage.current
      if (!box) return
      const zoom = clamp(wanted, minimumZoom, maximumZoom)
      const rect = box.getBoundingClientRect()
      const x = at ? at.clientX - rect.left : rect.width / 2
      const y = at ? at.clientY - rect.top : rect.height / 2
      const ratio = zoom / view.current.zoom
      touched.current = true
      field.current?.focus(x, y)
      look({ x: x - (x - view.current.x) * ratio, y: y - (y - view.current.y) * ratio, zoom }, true)
    },
    [look, stage]
  )

  const start = useCallback(() => {
    const box = stage.current
    if (!box) return
    const { width, height, center } = size.current
    const fitting = Math.min(1, box.clientWidth / width, (box.clientHeight - toolsHeight) / height)
    const zoom = fitting > 0.97 ? 1 : Math.max(readableZoom, fitting)
    look({ x: centered(width, box.clientWidth, center.x, zoom), y: centered(height, box.clientHeight - toolsHeight, center.y, zoom), zoom })
  }, [look, stage])

  const fit = useCallback(() => {
    const box = stage.current
    if (!box) return
    const left = Math.min(0, ...pulls.current.map((node) => node.x - node.halfWidth - 16))
    const top = Math.min(0, ...pulls.current.map((node) => node.y - node.halfHeight - 16))
    const width = Math.max(size.current.width, ...pulls.current.map((node) => node.x + node.halfWidth + 16)) - left
    const height = Math.max(size.current.height, ...pulls.current.map((node) => node.y + node.halfHeight + 16)) - top
    const zoom = clamp(Math.min(box.clientWidth / width, (box.clientHeight - toolsHeight) / height), minimumZoom, 1)
    touched.current = true
    look({ x: (box.clientWidth - width * zoom) / 2 - left * zoom, y: (box.clientHeight - toolsHeight - height * zoom) / 2 - top * zoom, zoom }, true)
  }, [look, stage])

  const centerOn = useCallback((id: string) => {
    const box = stage.current
    const node = pulls.current.find((item) => item.id === id)
    if (!box || !node) return
    const zoom = Math.max(readableZoom, target().zoom)
    touched.current = true
    look({ x: box.clientWidth / 2 - node.x * zoom, y: box.clientHeight / 2 - node.y * zoom, zoom }, true)
  }, [look, stage, target])

  useLayoutEffect(() => {
    const { center } = layout
    const before = anchor.current
    anchor.current = { x: center.x, y: center.y }
    if (!before || (!touched.current && !layout.isHeld)) {
      start()
      return
    }
    const { x, y, zoom } = view.current
    look({ x: x - (center.x - before.x) * zoom, y: y - (center.y - before.y) * zoom, zoom })
  }, [layout, look, start])

  useEffect(() => {
    field.current?.wake()
  }, [attractors])

  useEffect(() => {
    const box = stage.current
    if (!box || !canvas.current) return undefined
    const dots = new DotField(canvas.current, () => pulls.current, () => view.current)
    field.current = dots
    let width = 0
    const observer = new ResizeObserver(() => {
      dots.resize()
      const isWider = box.clientWidth !== width
      width = box.clientWidth
      if (isWider && !touched.current) start()
    })
    observer.observe(box)
    return () => {
      observer.disconnect()
      dots.stop()
      field.current = null
    }
  }, [stage, start])

  useStageInput(stage, { view, target, touched, look, zoomTo, onUndo, onRedo, onTap })

  const wake = useCallback(() => field.current?.wake(), [])

  return {
    wake, world, canvas, labels, view, percent, fit, centerOn,
    canZoomIn: percent < maximumZoom * 100,
    canZoomOut: percent > minimumZoom * 100,
    zoomIn: () => zoomTo(target().zoom * buttonStep),
    zoomOut: () => zoomTo(target().zoom / buttonStep),
    zoomReset: () => zoomTo(1)
  }
}

export type TreeCamera = ReturnType<typeof useTreeCamera>
