import type { ReactNode } from 'react'
import { t } from './texts'
import type { TreeState } from './useTreeState'

export function LevelBar({ tree, children }: { tree: TreeState; children: ReactNode }) {
  const { layout, allOpen, toggleAll, onlyChanged, setOnlyChanged } = tree
  return (
    <div className="level-bar">
      <span className="flow-bar__title">{t('callers')}</span>
      <span className="dx-pill">{layout.callers}</span>
      <span className="dx-panel__space" />
      {children}
      <button type="button" className={allOpen ? 'flow-chip flow-chip--on' : 'flow-chip'} aria-pressed={allOpen} onClick={toggleAll}>{t(allOpen ? 'levels-close' : 'levels-open')}</button>
      <button type="button" className={onlyChanged ? 'flow-chip flow-chip--on' : 'flow-chip'} aria-pressed={onlyChanged} title={t('only-changed-tip')} onClick={() => setOnlyChanged(!onlyChanged)}>{t('only-changed')}</button>
      <span className="dx-panel__space" />
      <span className="flow-bar__title">{t('called')}</span>
      <span className="dx-pill">{layout.called}</span>
    </div>
  )
}
