import type { CallGraph } from './callGraph'
import { FlowDot, type FlowFilter } from './FlowDot.component'
import { FlowRest } from './FlowRest.component'

const shownDots = 4

interface FlowDotsProps {
  graph: CallGraph
  flows: number[]
  functions: number[]
  filter: FlowFilter
  wasDragged?: () => boolean
  onShowAll: (flows: number[]) => void
}

export function FlowDots({ graph, flows, functions, filter, wasDragged, onShowAll }: FlowDotsProps) {
  const sorted = [...flows].sort((one, other) => one - other)
  const shown = sorted.slice(0, shownDots)
  const rest = sorted.slice(shownDots)
  return (
    <span className="flow-dots" title="">
      {shown.map((flow, index) => (
        <FlowDot key={flow} className="flow-dots__dot" graph={graph} flow={flow} place={index + 1} count={sorted.length} functions={functions} filter={filter} wasDragged={wasDragged} />
      ))}
      {rest.length > 0 && <FlowRest graph={graph} flows={rest} before={shownDots} functions={functions} filter={filter} onShowAll={() => onShowAll(sorted)} />}
    </span>
  )
}
