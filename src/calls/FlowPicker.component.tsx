import { useState } from 'react'
import { t } from './texts'
import { searchWords } from './search'
import { CutName } from './CutName.component'
import { EntryGlyph } from './EntryGlyph.component'
import { FlowCheck } from './FlowCheck.component'
import { FlowMark } from './FlowMark.component'
import type { TreeState } from './useTreeState'

export function FlowPicker({ tree, only }: { tree: TreeState; only?: number[] }) {
  const { graph, chosen, toggleFlow, clearFlows } = tree
  const [text, setText] = useState('')
  const matches = searchWords(text)
  const items = graph.flows.map((item, index) => ({ item, index })).filter(({ index }) => !only || only.includes(index))
  const found = items.filter(({ item }) => matches(`${item.label} ${item.entryFile}`))
  const hasAll = !only && text.trim() === ''
  const isAll = chosen.size === 0
  return (
    <span className="flow-picker">
      <input autoFocus className="dx-pop__search" value={text} placeholder={t('flow-find')} aria-label={t('flow-find')} onChange={(event) => setText(event.target.value)} />
      <span className="flow-picker__list" role="listbox" aria-multiselectable="true" aria-label={t('flows')}>
        {hasAll && (
          <button type="button" role="option" aria-selected={isAll} className="flow-option" onClick={clearFlows}>
            <FlowCheck isOn={isAll} />
            {t('flow-every')}
          </button>
        )}
        {found.map(({ item, index }) => (
          <button key={index} type="button" role="option" aria-selected={chosen.has(index)} className="flow-option" title={`${item.label}\n${item.entryFile}`} onClick={() => toggleFlow(index)}>
            <FlowCheck isOn={chosen.has(index)} />
            <FlowMark flow={index} />
            <EntryGlyph flow={item} />
            <CutName name={item.label} />
            <small>{t(`entry-${item.kind}`)}</small>
          </button>
        ))}
        {found.length === 0 && <span className="dx-empty">{t('flow-none')}</span>}
      </span>
    </span>
  )
}
