import { memo, type PointerEvent } from 'react'
import type { ChangedFile } from './changedFile'
import { t } from './texts'
import { CutName } from './CutName.component'
import { FileIcon } from './FileIcon.component'
import { fileName } from './names'
import type { CallGraph } from './callGraph'
import { EntryGlyph } from './EntryGlyph.component'
import { currentFoundColor, foundColor, lineColor, selectedColor } from './flowColors'
import type { FlowFilter } from './FlowDot.component'
import { FlowDots } from './FlowDots.component'
import { fileTitle } from './nodeDetail'
import type { FlowNode } from './useFlowWindow'
import { nodeSize, type TreeNode } from './treeModel'

export interface NodeActions {
  grab: (id: string, event: PointerEvent<HTMLElement>) => void
  hover: (id: string | null) => void
  pick: (id: string) => void
  toggle: (id: string, open: boolean) => void
  uncover: (id: string) => void
  showFlows: (node: FlowNode) => void
  wasDragged: () => boolean
}

export type FoundMark = 'none' | 'found' | 'current'

interface CallNodeProps {
  node: TreeNode
  graph: CallGraph
  x: number
  y: number
  detail: string
  change: ChangedFile | null
  faded: boolean
  gone: boolean
  picked: boolean
  found: FoundMark
  filter: FlowFilter
  actions: NodeActions
}

export const CallNode = memo(function CallNode({ node, graph, x, y, detail, change, faded, gone, picked, found, filter, actions }: CallNodeProps) {
  const flowBorder = lineColor
  const ownBorder = picked ? selectedColor : flowBorder
  const foundBorder = found === 'current' ? currentFoundColor : foundColor
  const style = { transform: `translate(${x - nodeSize.width / 2}px, ${y - nodeSize.height / 2}px)`, borderColor: found === 'none' ? ownBorder : foundBorder }
  const classes = ['call-node']
  if (picked) classes.push('call-node--on')
  if (gone) classes.push('call-node--gone')
  if (faded) classes.push('call-node--faded')
  if (found !== 'none') classes.push(`call-node--${found}`)
  if (node.hidden > 0) {
    const text = t(node.onlyCreated ? 'node-created' : 'node-rest', { count: node.hidden })
    const hint = node.onlyCreated ? t('node-created-tip') : undefined
    return (
      <div className={`${classes.join(' ')} call-node--rest`} data-node={node.id} style={style} onPointerDown={(event) => actions.grab(node.id, event)}>
        <button type="button" className="call-node__main" title={hint} onClick={() => actions.uncover(node.hiddenKey)}>{text}</button>
      </div>
    )
  }
  const name = fileName(node.file)
  const isEntry = node.entries.length > 0
  const entry = node.flows.map((index) => graph.flows[index]).find((flow) => flow.label === node.entries[0])
  const more = node.entries.length > 1 ? ` +${node.entries.length - 1}` : ''
  const title = isEntry ? `${node.entries[0]}${more}` : fileTitle(node.file)
  const subtitle = isEntry ? name : detail
  const hasDetail = subtitle !== '' || node.flows.length > 1
  const moreTitle = node.open ? t('node-close') : t(node.side === 'in' ? 'node-callers' : 'node-called', { count: node.more })
  const tip = isEntry ? `${node.entries.join('\n')}\n${node.file}` : `${node.file}\n${detail}`
  return (
    <div className={classes.join(' ')} data-node={node.id} style={style} onPointerDown={(event) => actions.grab(node.id, event)} onMouseEnter={() => actions.hover(node.id)} onMouseLeave={() => actions.hover(null)}>
      <button type="button" className={`call-node__main call-node__main--${node.side}`} title={tip} aria-pressed={picked} onClick={() => actions.pick(node.id)}>
        {entry ? <EntryGlyph flow={entry} /> : <FileIcon name={name} size={18} />}
        <span className="call-node__text">
          <span className={change ? `dx-cut file-ink--${change.status}` : 'dx-cut'}>{isEntry ? <CutName name={title} /> : title}</span>
          {hasDetail && (
            <span className="call-node__detail">
              <span className="dx-cut">{subtitle}</span>
              {node.flows.length > 1 && <FlowDots graph={graph} flows={node.flows} functions={node.functions} filter={filter} wasDragged={actions.wasDragged} onShowAll={(flows) => actions.showFlows({ title, flows })} />}
            </span>
          )}
        </span>
        {change && <b className={`mono file-ink--${change.status}`}>{change.status}</b>}
      </button>
      {node.more > 0 && <button type="button" className={`call-node__more call-node__more--${node.side}`} title={moreTitle} aria-label={moreTitle} aria-expanded={node.open} onClick={() => actions.toggle(node.id, !node.open)}>{node.open ? '−' : `+${node.more}`}</button>}
    </div>
  )
})
