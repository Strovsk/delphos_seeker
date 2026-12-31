import type { SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { t } from './texts'
import type { CallGraph } from './callGraph'
import { FlowDot, type FlowFilter } from './FlowDot.component'
import { manyFlows } from './useFlowWindow'
import { useHoverTray } from './useHoverTray'

interface FlowRestProps {
  graph: CallGraph
  flows: number[]
  before: number
  functions: number[]
  filter: FlowFilter
  onShowAll: () => void
}

function keepHere(event: SyntheticEvent): void {
  event.stopPropagation()
}

export function FlowRest({ graph, flows, before, functions, filter, onShowAll }: FlowRestProps) {
  const { place, show, stay, leave } = useHoverTray()
  const showAll = (event: SyntheticEvent) => {
    event.stopPropagation()
    onShowAll()
  }
  const hasMarked = flows.some((flow) => filter.chosen.has(flow))
  if (flows.length > manyFlows) {
    return <span className={hasMarked ? 'flow-rest flow-rest--window flow-rest--on' : 'flow-rest flow-rest--window'} title={t('flow-see-all', { count: flows.length + before })} onPointerDown={keepHere} onClick={showAll}>+{flows.length}</span>
  }
  return (
    <>
      <span className={place || hasMarked ? 'flow-rest flow-rest--on' : 'flow-rest'} onMouseEnter={(event) => show(event.currentTarget)} onMouseLeave={leave}>+{flows.length}</span>
      {place && createPortal(
        <span className="flow-tray" style={place} onMouseEnter={stay} onMouseLeave={leave} onPointerDown={keepHere} onClick={keepHere}>
          {flows.map((flow, index) => (
            <FlowDot key={flow} below={place.top !== undefined} className="flow-tray__dot" graph={graph} flow={flow} place={before + index + 1} count={before + flows.length} functions={functions} filter={filter} />
          ))}
        </span>,
        document.body
      )}
    </>
  )
}
