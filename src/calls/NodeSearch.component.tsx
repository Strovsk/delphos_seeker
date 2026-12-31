import type { KeyboardEvent } from 'react'
import { t } from './texts'
import { Icon } from './Icon.component'
import type { NodeSearchState } from './useNodeSearch'

export function NodeSearch({ search }: { search: NodeSearchState }) {
  const { text, write, step, close, at, count, closed, openClosed, isSearching, input, isOpen } = search
  if (!isOpen) return null
  const isEmpty = isSearching && count === 0 && closed === 0
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close()
    if (event.key !== 'Enter') return
    event.preventDefault()
    step(event.shiftKey ? -1 : 1)
  }
  return (
    <div className="node-search" role="search">
      <div className="node-search__box">
        <Icon name="search" size={16} />
        <input ref={input} autoFocus value={text} placeholder={t('node-search')} aria-label={t('node-search')} onChange={(event) => write(event.target.value)} onKeyDown={onKeyDown} />
        <span role="status" className={isEmpty ? 'node-search__count node-search__count--none' : 'node-search__count'}>
          {isEmpty && t('node-search-empty')}
          {count > 0 && t('node-search-at', { at, count })}
        </span>
        {text !== '' && (
          <>
            <button type="button" title={t('node-search-before')} aria-label={t('node-search-before')} className="node-search__before" disabled={count === 0} onClick={() => step(-1)}><Icon name="chevronDown" size={14} /></button>
            <button type="button" title={t('node-search-next')} aria-label={t('node-search-next')} disabled={count === 0} onClick={() => step(1)}><Icon name="chevronDown" size={14} /></button>
          </>
        )}
        <button type="button" title={t('node-search-close')} aria-label={t('node-search-close')} onClick={close}><Icon name="close" size={14} /></button>
      </div>
      {closed > 0 && <button type="button" className="node-search__more" title={t('node-search-closed-tip')} onClick={openClosed}>{t(closed === 1 ? 'node-search-closed-one' : 'node-search-closed', { count: closed })}</button>}
    </div>
  )
}
