import type { CallModule } from './callTreeTypes'
import { t } from './texts'
import { Glyph } from './Glyph.component'
import { highlight, languageOf } from './highlight'
import { FlowDots } from './FlowDots.component'
import { sharesFlow } from './treeHighlight'
import { fileTitle } from './nodeDetail'
import { nodeFacts, pickedNode } from './nodeFacts'
import { NodePlace } from './NodePlace.component'
import { NodeRoutes } from './NodeRoutes.component'
import { NodeTitle } from './NodeTitle.component'
import type { TreeNode } from './treeModel'
import type { TreeState } from './useTreeState'

const shownCalls = 3
const verbs: Record<string, string> = { reference: 'verb-uses', new: 'verb-creates', dispatch: 'verb-dispatches' }

interface CallDetailProps {
  file: string
  tree: TreeState
  module: CallModule | null
  onOpen: (file: string) => void
  onFocus: (file: string) => void
}

function verbOf(node: TreeNode, tree: TreeState): string {
  const kinds = new Set(node.links.map((link) => tree.graph.data.calls[link.call].kind))
  const [only] = kinds
  const isKnown = kinds.size === 1 && only in verbs
  return t(isKnown ? verbs[only] : 'verb-calls')
}

function DetailCalls({ file, node, tree }: { file: string; node: TreeNode; tree: TreeState }) {
  const { graph, chosen, flowWindow, flowFilter } = tree
  const parent = node.parentFile ?? file
  const [caller, called] = node.side === 'in' ? [node.file, parent] : [parent, node.file]
  const inFlow = node.links.filter((link) => sharesFlow(chosen, link.flows))
  const links = inFlow.length > 0 ? inFlow : node.links
  const rest = links.length - shownCalls
  return (
    <div className="call-detail__calls">
      <span className="dx-cut" title={`${caller}\n${called}`}>
        <strong>{fileTitle(caller)}</strong> {verbOf(node, tree)} <strong>{fileTitle(called)}</strong>
        {rest > 0 && ` ${t(rest === 1 ? 'calls-rest-one' : 'calls-rest', { count: rest })}`}
      </span>
      {links.slice(0, shownCalls).map((link) => {
        const call = graph.data.calls[link.call]
        const tokens = highlight(call.text, languageOf(caller), null)
        return (
          <span key={link.call} className="call-detail__line" title={call.text}>
            <span className="call-detail__flows"><FlowDots graph={graph} flows={link.flows} functions={[call.from]} filter={flowFilter} onShowAll={(flows) => flowWindow.showNode({ title: fileTitle(node.file), flows })} /></span>
            <span className="call-detail__number">{call.line}</span>
            <code className="dx-cut">{tokens.map((token, index) => <span key={index} className={token.kind && `tk-${token.kind}`}>{token.text}</span>)}</code>
          </span>
        )
      })}
    </div>
  )
}

export function CallDetail({ file, tree, module, onOpen, onFocus }: CallDetailProps) {
  const { layout, picked, graph, chosen } = tree
  const node = pickedNode(layout.nodes, picked, chosen)
  const facts = nodeFacts(graph, file, node)
  return (
    <div className="call-detail">
      <div className="call-detail__head">
        <NodeTitle facts={facts} tree={tree} module={module} />
        <button type="button" className="call-detail__button" onClick={() => onOpen(facts.file)}>{t('node-open')}</button>
        {node && (
          <button type="button" className="call-detail__button" onClick={() => onFocus(node.file)}>
            <Glyph name="focus" size={14} />
            {t('node-focus')}
          </button>
        )}
      </div>
      <NodeRoutes facts={facts} tree={tree} />
      <div className="call-detail__body">
        <NodePlace facts={facts} tree={tree} />
        {node && node.links.length > 0 && <DetailCalls file={file} node={node} tree={tree} />}
      </div>
    </div>
  )
}
