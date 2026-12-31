import type { CallFlow } from './callTreeTypes'

export interface FlowArea {
  name: string
  isKind: boolean
  flows: number[]
}

export interface FlowRow {
  area: FlowArea
  flow: number | null
  isOpen: boolean
}

const routeKinds = ['page', 'route']
const quietPart = /^(api|v\d+|\[.*\]|\{.*\}|:.*)$/

function pathOf(label: string): string {
  return label.slice(Math.max(0, label.indexOf('/')))
}

export function areaOf({ kind, label }: CallFlow): string {
  if (!routeKinds.includes(kind) || !label.includes('/')) return kind
  const parts = pathOf(label).split('/').filter(Boolean)
  const place = parts.findIndex((part) => !quietPart.test(part))
  const size = place < 0 ? parts.length : place + 1
  return `/${parts.slice(0, size).join('/')}`
}

export function labelInArea(label: string, area: FlowArea): string {
  if (area.isKind) return label
  const method = label.slice(0, Math.max(0, label.indexOf('/')))
  const rest = pathOf(label).slice(area.name.length)
  return `${method}${rest || '/'}`
}

export function flowAreas(flows: CallFlow[], indexes: number[]): FlowArea[] {
  const areas = new Map<string, FlowArea>()
  for (const index of indexes) {
    const name = areaOf(flows[index])
    const area = areas.get(name) ?? { name, isKind: !name.startsWith('/'), flows: [] }
    area.flows.push(index)
    areas.set(name, area)
  }
  return [...areas.values()].sort((one, other) => Number(one.isKind) - Number(other.isKind) || one.name.localeCompare(other.name))
}

export function flowRows(areas: FlowArea[], isOpen: (area: FlowArea) => boolean): FlowRow[] {
  return areas.flatMap((area) => {
    const open = isOpen(area)
    const head: FlowRow = { area, flow: null, isOpen: open }
    const inside = open ? area.flows.map((flow) => ({ area, flow, isOpen: open })) : []
    return [head, ...inside]
  })
}
