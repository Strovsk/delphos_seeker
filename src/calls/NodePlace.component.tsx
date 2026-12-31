import { t } from './texts'
import { CopyPath } from './CopyPath.component'
import { shortName } from './nodeDetail'
import type { NodeFacts } from './nodeFacts'
import type { TreeState } from './useTreeState'

export function NodePlace({ facts, tree }: { facts: NodeFacts; tree: TreeState }) {
  const { file } = facts
  const functions = facts.functions.map((id) => tree.graph.data.functions[id])
  const named = functions.filter((item) => item.name !== '')
  const places = named.map((item) => t('info-line', { name: shortName(item.name, item.file), line: item.line }))
  return (
    <div className="node-place">
      <div className="node-place__row">
        <span className="node-term">{t('info-path')}</span>
        <code className="dx-cut" title={file}>{file}</code>
        <CopyPath path={file} />
      </div>
      {places.length > 0 && (
        <div className="node-place__row">
          <span className="node-term">{t('info-function')}</span>
          <code className="dx-cut" title={places.join('\n')}>{places.join('   ')}</code>
        </div>
      )}
    </div>
  )
}
