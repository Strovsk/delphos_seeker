import type { ReactNode } from 'react'
import { t } from './texts'
import { Glyph } from './Glyph.component'
import { EyeButton } from './EyeButton.component'
import { FlowSelect } from './FlowSelect.component'
import type { TreeState } from './useTreeState'

export function FlowBar({ tree, children }: { tree: TreeState; children: ReactNode }) {
  const { graph, canShowTests, withTests, setWithTests } = tree
  return (
    <div className="flow-bar">
      <span className="flow-bar__title">{t('flows')}</span>
      {graph.flows.length === 0 && <span className="dx-dim">{t('flow-empty')}</span>}
      {graph.flows.length > 0 && (
        <>
          <FlowSelect tree={tree} />
          <EyeButton tree={tree} />
        </>
      )}
      {canShowTests && (
        <button type="button" className={withTests ? 'flow-chip flow-chip--on' : 'flow-chip'} aria-pressed={withTests} title={t('flow-tests-tip')} onClick={() => setWithTests(!withTests)}>
          <Glyph name="test" size={13} />
          <span className="flow-chip__wide">{t('flow-tests')}</span>
        </button>
      )}
      <span className="dx-panel__space" />
      {children}
    </div>
  )
}
