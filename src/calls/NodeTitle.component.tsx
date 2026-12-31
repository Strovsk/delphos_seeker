import type { CallModule } from './callTreeTypes'
import { t } from './texts'
import { FileIcon } from './FileIcon.component'
import { fileName } from './names'
import { roleText } from './modules'
import { fileTitle } from './nodeDetail'
import type { NodeFacts } from './nodeFacts'
import type { TreeState } from './useTreeState'

interface NodeTitleProps {
  facts: NodeFacts
  tree: TreeState
  module: CallModule | null
}

export function NodeTitle({ facts, tree, module }: NodeTitleProps) {
  const { file, callers, called } = facts
  const functions = facts.functions.map((id) => tree.graph.data.functions[id])
  const typed = functions.find((item) => module && item.roles[module])
  const role = typed ? roleText(typed, module) : ''
  const tag = typed && module ? `#${module}_${typed.roles[module]}` : ''
  return (
    <span className="node-title">
      <FileIcon name={fileName(file)} size={18} />
      <strong className="dx-cut" title={file}>{fileTitle(file)}</strong>
      {role && <span className="node-title__role" title={tag}>{role}</span>}
      <span className="node-title__count" title={t('info-links-tip')}>{t('info-links', { callers, called })}</span>
    </span>
  )
}
