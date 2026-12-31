import { t } from './texts'
import { Icon } from './Icon.component'
import { CutName } from './CutName.component'
import { FlowMark } from './FlowMark.component'
import { FlowPicker } from './FlowPicker.component'
import { MenuPopover } from './MenuPopover.component'
import { manyFlows } from './useFlowWindow'
import type { TreeState } from './useTreeState'

const shownDots = 6

export function FlowSelect({ tree }: { tree: TreeState }) {
  const { graph, chosen, flowWindow } = tree
  const picked = graph.flows.length === 1 ? [0] : [...chosen]
  const [only] = picked
  const names = picked.map((index) => graph.flows[index].label).join('\n')
  const text = picked.length === 0 ? t('flow-every') : t('flow-count', { count: picked.length })
  const label = (
    <>
      {picked.slice(0, shownDots).map((index) => <FlowMark key={index} flow={index} />)}
      <span className="flow-select__name">{picked.length === 1 ? <CutName name={graph.flows[only].label} /> : text}</span>
      <Icon name="chevronDown" size={14} weight={1.6} />
    </>
  )
  if (graph.flows.length > manyFlows) {
    const toggle = flowWindow.isOpen ? flowWindow.close : flowWindow.showAll
    return <button type="button" className="dx-select flow-select flow-select--window" title={names || text} aria-haspopup="dialog" aria-expanded={flowWindow.isOpen} onClick={toggle}>{label}</button>
  }
  return (
    <MenuPopover className="dx-select flow-select" align="left" title={names || text} label={label}>
      {() => <FlowPicker tree={tree} />}
    </MenuPopover>
  )
}
