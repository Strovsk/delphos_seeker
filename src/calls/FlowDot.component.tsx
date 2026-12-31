import type { MouseEvent } from 'react'
import { Tooltip } from './Tooltip.component'
import type { CallGraph } from './callGraph'
import { FlowMark } from './FlowMark.component'
import { FlowTip } from './FlowTip.component'

export interface FlowFilter {
  chosen: ReadonlySet<number>
  toggleFlow: (flow: number) => void
}

interface FlowDotProps {
  graph: CallGraph
  flow: number
  place: number
  count: number
  functions: number[]
  filter: FlowFilter
  className: string
  below?: boolean
  wasDragged?: () => boolean
}

export function FlowDot({ graph, flow, place, count, functions, filter, className, below, wasDragged }: FlowDotProps) {
  const isOn = filter.chosen.has(flow)
  const toggle = (event: MouseEvent) => {
    event.stopPropagation()
    if (!wasDragged?.()) filter.toggleFlow(flow)
  }
  return (
    <Tooltip below={below} className={isOn ? `${className} flow-dot-pick flow-dot-pick--on` : `${className} flow-dot-pick`} content={<FlowTip graph={graph} flow={flow} place={place} count={count} functions={functions} isOn={isOn} />}>
      <i onClick={toggle}><FlowMark flow={flow} /></i>
    </Tooltip>
  )
}
