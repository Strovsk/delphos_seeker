import { t } from './texts'
import { CutName } from './CutName.component'
import { EntryGlyph } from './EntryGlyph.component'
import { FlowPicker } from './FlowPicker.component'
import { MenuPopover } from './MenuPopover.component'
import { fileTitle } from './nodeDetail'
import type { NodeFacts } from './nodeFacts'
import { manyFlows } from './useFlowWindow'
import type { TreeState } from './useTreeState'

const shownRoutes = 2
const plainKinds = ['page', 'route']

export function NodeRoutes({ facts, tree }: { facts: NodeFacts; tree: TreeState }) {
  const { graph, chosen, toggleFlow, flowWindow } = tree
  const { routes, isEntry } = facts
  const chosenHere = routes.filter((route) => chosen.has(route))
  const others = routes.filter((route) => !chosen.has(route))
  const ordered = [...chosenHere, ...others]
  const shown = ordered.slice(0, shownRoutes)
  const rest = routes.length - shown.length
  return (
    <div className="node-routes">
      <span className="node-term">{t(isEntry ? 'info-own-route' : 'info-routes')}</span>
      {routes.length === 0 && <span className="dx-dim">{t('info-no-route')}</span>}
      {shown.map((index) => {
        const { label, kind, entryFile } = graph.flows[index]
        const isOn = chosen.has(index)
        return (
          <button key={index} type="button" className={isOn ? 'node-route node-route--on' : 'node-route'} title={t('info-route-tip', { label, file: entryFile })} aria-pressed={isOn} onClick={() => toggleFlow(index)}>
            <EntryGlyph flow={graph.flows[index]} />
            <CutName name={label} />
            {!plainKinds.includes(kind) && <small>{t(`entry-${kind}`)}</small>}
          </button>
        )
      })}
      {rest > 0 && routes.length > manyFlows && <button type="button" className="node-route node-route--more" title={t('info-route-all')} aria-haspopup="dialog" onClick={() => flowWindow.showNode({ title: fileTitle(facts.file), flows: routes })}>{`+${rest}`}</button>}
      {rest > 0 && routes.length <= manyFlows && (
        <MenuPopover className="node-route node-route--more" align="up" title={t('info-route-all')} label={`+${rest}`}>
          {() => <FlowPicker tree={tree} only={routes} />}
        </MenuPopover>
      )}
    </div>
  )
}
