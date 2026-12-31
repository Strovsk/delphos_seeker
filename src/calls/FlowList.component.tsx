import { useMemo, useState } from 'react'
import { t } from './texts'
import { CutName } from './CutName.component'
import { useWindowedRows } from './useWindowedRows'
import { EntryGlyph } from './EntryGlyph.component'
import { FlowAreaRow } from './FlowAreaRow.component'
import { flowAreas, flowRows, labelInArea, type FlowArea } from './flowAreas'
import { FlowCheck } from './FlowCheck.component'
import { FlowMark } from './FlowMark.component'
import type { TreeState } from './useTreeState'

const rowHeight = 32

interface FlowListProps {
  tree: TreeState
  flows: number[]
  opensAll: boolean
  emptyText: string
}

export function FlowList({ tree, flows, opensAll, emptyText }: FlowListProps) {
  const { graph, chosen, toggleFlow, markFlows, flowWindow } = tree
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const areas = useMemo(() => flowAreas(graph.flows, flows), [graph, flows])
  const first = areas[0]?.name
  const isOpen = (area: FlowArea) => opensAll || (toggled.get(area.name) ?? area.name === first)
  const rows = flowRows(areas, isOpen)
  const { scroller, onScroll, start, end } = useWindowedRows(rows.length, rowHeight)
  return (
    <div className="flow-list" ref={scroller} onScroll={onScroll} onMouseLeave={() => flowWindow.hover(null)}>
      {rows.length === 0 && <p className="dx-empty">{emptyText}</p>}
      <div style={{ height: rows.length * rowHeight }}>
        <div style={{ transform: `translateY(${start * rowHeight}px)` }}>
          {rows.slice(start, end).map(({ area, flow, isOpen: open }) => {
            if (flow === null) {
              const marked = area.flows.filter((index) => chosen.has(index)).length
              return <FlowAreaRow key={area.name} area={area} marked={marked} isOpen={open} onMark={(isOn) => markFlows(area.flows, isOn)} onToggle={() => setToggled(new Map(toggled).set(area.name, !open))} />
            }
            const { label, entryFile } = graph.flows[flow]
            const isOn = chosen.has(flow)
            return (
              <button key={flow} type="button" role="checkbox" aria-checked={isOn} className="flow-row" title={`${label}\n${entryFile}`} onClick={() => toggleFlow(flow)} onMouseEnter={() => flowWindow.hover(flow)}>
                <FlowCheck isOn={isOn} />
                <FlowMark flow={flow} />
                <EntryGlyph flow={graph.flows[flow]} />
                <CutName name={labelInArea(label, area)} />
              </button>
            )
          })}
        </div>
      </div>
      <span className="visually-hidden" role="status">{t('flow-found', { count: flows.length })}</span>
    </div>
  )
}
