import { useMemo, useState } from 'react'
import { t } from './texts'
import { Icon } from './Icon.component'
import { searchWords } from './search'
import { EyeButton } from './EyeButton.component'
import { FlowList } from './FlowList.component'
import type { FlowScope } from './useFlowWindow'
import type { TreeState } from './useTreeState'
import { useWindowPlace } from './useWindowPlace'

export function FlowWindow({ tree }: { tree: TreeState }) {
  const { graph, chosen, clearFlows, flowWindow } = tree
  const { node, scope, chooseScope, close } = flowWindow
  const { box, grab } = useWindowPlace()
  const [text, setText] = useState('')
  const pools = useMemo(() => {
    const all = graph.flows.map((_flow, index) => index)
    return { node: node?.flows ?? [], all, picked: [...chosen] }
  }, [graph, node, chosen])
  const pool = pools[scope]
  const isSearching = text.trim() !== ''
  const found = useMemo(() => {
    const matches = searchWords(text)
    return pool.filter((index) => matches(`${graph.flows[index].label} ${graph.flows[index].entryFile}`))
  }, [pool, graph, text])
  const scopes: FlowScope[] = node ? ['node', 'all', 'picked'] : ['all', 'picked']
  const emptyText = t(isSearching ? 'flow-none' : 'flow-none-picked')
  const place = scope === 'node' && node ? t('flows-through', { name: node.title }) : t('flows-tree')
  const count = chosen.size === 1 ? t('picked-one') : t('picked-count', { count: chosen.size })
  return (
    <div className="flow-window" ref={box} role="dialog" aria-label={t('flows')} onKeyDown={(event) => event.key === 'Escape' && close()}>
      <div className="flow-window__head" title={t('window-drag')} onPointerDown={grab}>
        <strong>{t('flows')}</strong>
        <span className="dx-cut" title={place}>{place}</span>
        <button type="button" className="flow-window__close" title={t('bar-close')} aria-label={t('bar-close')} onClick={close}><Icon name="close" size={15} weight={1.6} /></button>
      </div>
      <label className="flow-window__search">
        <Icon name="search" size={15} />
        <input autoFocus value={text} placeholder={t('flow-find')} aria-label={t('flow-find')} onChange={(event) => setText(event.target.value)} />
        {isSearching && <small>{t('flow-found', { count: found.length })}</small>}
      </label>
      <div className="flow-window__scopes">
        {scopes.map((item) => (
          <button key={item} type="button" className={item === scope ? 'flow-chip flow-chip--on' : 'flow-chip'} aria-pressed={item === scope} onClick={() => chooseScope(item)}>
            {t(`scope-${item}`)}
            <span className="flow-window__size">{pools[item].length}</span>
          </button>
        ))}
      </div>
      <FlowList key={`${scope} ${node?.title}`} tree={tree} flows={found} opensAll={isSearching || scope === 'picked'} emptyText={emptyText} />
      <div className="flow-window__foot">
        <span role="status">{chosen.size === 0 ? t('picked-none') : count}</span>
        <button type="button" className="flow-window__clear" disabled={chosen.size === 0} onClick={clearFlows}>{t('picked-clear')}</button>
        <EyeButton tree={tree} />
      </div>
    </div>
  )
}
