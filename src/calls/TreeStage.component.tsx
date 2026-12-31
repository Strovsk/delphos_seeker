import { useCallback, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { CallModule } from './callTreeTypes'
import type { ChangedFile } from './changedFile'
import { t } from './texts'
import { CallNode, type FoundMark, type NodeActions } from './CallNode.component'
import { CenterNode } from './CenterNode.component'
import type { Attractor } from './dotField'
import { LaneBands } from './LaneBands.component'
import { nodeDetail } from './nodeDetail'
import { nodeFocus } from './nodeFocus'
import { NodeSearch } from './NodeSearch.component'
import { nodePlaces } from './nodePlaces'
import { nodeSpread } from './nodeSpread'
import { TreeLines } from './TreeLines.component'
import { centerId, centerWidth, nodeSize, type TreeEdge, type TreeNode } from './treeModel'
import { outsideEdges, outsideNodes } from './treeHighlight'
import { pathToCenter, treeLines } from './treeLines'
import { useFocusGlide } from './useFocusGlide'
import { useLiveDrag, type LiveTree } from './useLiveDrag'
import { useNodeSearch } from './useNodeSearch'
import { useNodeMoves, type Point } from './useNodeMoves'
import { useTreeCamera } from './useTreeCamera'
import type { TreeState } from './useTreeState'
import { ZoomTools } from './ZoomTools.component'

const nothing: ReadonlySet<string> = new Set()

interface TreeStageProps {
  file: string
  tree: TreeState
  module: CallModule | null
  changes: ReadonlyMap<string, ChangedFile>
}

export function TreeStage({ file, tree, module, changes }: TreeStageProps) {
  const { graph, layout, chosen, hidesRest, functionScope, onlyChanged, picked, pick, focused, unfocus, toggle, uncover, flowWindow, flowFilter } = tree
  const { shownFlows, preview, showNode } = flowWindow
  const stage = useRef<HTMLDivElement>(null)
  const zoom = useRef<() => number>(() => 1)
  const [hovered, setHovered] = useState<string | null>(null)
  const live = useRef<LiveTree | null>(null)
  const startLive = useLiveDrag(stage, live)
  const zoomOf = useCallback(() => zoom.current(), [])
  const { moves, grab, undo, redo, reset, wasDragged } = useNodeMoves(stage, zoomOf, startLive)
  const focus = useMemo(() => nodeFocus(layout, focused, chosen), [layout, focused, chosen])
  const mark = preview === null ? focus : null
  const outside = useMemo(() => outsideNodes(layout, shownFlows, mark), [layout, shownFlows, mark])
  const hidesNow = hidesRest && preview === null
  const goneNodes = hidesNow ? outside : nothing
  const goneEdges = useMemo(() => (hidesNow ? outsideEdges(layout, shownFlows, outside) : null), [hidesNow, layout, shownFlows, outside])
  const settled = useMemo(() => nodePlaces(layout, moves), [layout, moves])
  const places = useMemo(() => nodeSpread(layout, settled, focus, [...moves.keys()]), [layout, settled, focus, moves])
  const placeOf = useCallback((id: string, base: Point): Point => places.get(id) ?? base, [places])
  const attractors = useMemo<Attractor[]>(() => {
    const { x, y } = placeOf(centerId, layout.center)
    const center = { id: centerId, x, y, halfWidth: centerWidth / 2, halfHeight: layout.center.height / 2, pull: 1.35 }
    const others = layout.nodes.map((node) => ({ id: node.id, x: places.get(node.id)?.x ?? node.x, y: places.get(node.id)?.y ?? node.y, halfWidth: nodeSize.width / 2, halfHeight: nodeSize.height / 2, pull: goneNodes.has(node.id) ? 0 : 1 }))
    return [center, ...others]
  }, [layout, placeOf, places, goneNodes])
  const camera = useTreeCamera(stage, { layout, attractors, onUndo: undo, onRedo: redo, onTap: unfocus })
  zoom.current = () => camera.view.current.zoom
  live.current = { layout, moves, spread: focus, places, attractors, wake: camera.wake }
  const finishGlide = useFocusGlide(stage, live, { layout, spread: focus, places })

  const search = useNodeSearch(stage, tree, goneNodes, file, camera.centerOn)
  const { found } = search
  const markOf = (id: string): FoundMark => {
    if (!found?.has(id)) return 'none'
    return id === search.current ? 'current' : 'found'
  }

  const lines = useMemo(() => {
    const isReference = (edge: TreeEdge) => edge.links.length > 0 && edge.links.every((link) => graph.data.calls[link.call].kind === 'reference')
    return treeLines(layout, placeOf, isReference)
  }, [layout, placeOf, graph])

  const faded = useMemo(() => {
    if (found) return new Set(layout.nodes.filter((node) => !found.has(node.id)).map((node) => node.id))
    if (mark) return outside
    const isOutOfFunction = (node: TreeNode) => {
      if (!functionScope || node.parent !== null) return false
      const ends = node.links.map(({ call }) => (node.side === 'in' ? graph.data.calls[call].to : graph.data.calls[call].from))
      return !ends.some((end) => functionScope[node.side].has(end))
    }
    const out = layout.nodes.filter((node) => (onlyChanged && !changes.has(node.file)) || outside.has(node.id) || isOutOfFunction(node))
    const ids = new Set(out.map((node) => node.id))
    for (const node of layout.nodes) if (functionScope && node.parent && ids.has(node.parent)) ids.add(node.id)
    return ids
  }, [layout, functionScope, onlyChanged, changes, outside, graph, mark, found])

  const lit = useMemo(() => {
    if (layout.isUpright) return new Set(layout.edges.filter((edge) => edge.from === hovered || edge.to === hovered).map((edge) => edge.id))
    return pathToCenter(layout, hovered)
  }, [layout, hovered])

  const actions = useMemo<NodeActions>(() => {
    const choose = (id: string) => {
      if (!wasDragged()) pick(id)
    }
    const open = (id: string) => {
      if (!wasDragged()) uncover(id)
    }
    const hold = (id: string, event: PointerEvent<HTMLElement>) => {
      finishGlide()
      grab(id, event)
    }
    return { grab: hold, hover: setHovered, pick: choose, toggle, uncover: open, showFlows: showNode, wasDragged }
  }, [grab, wasDragged, finishGlide, pick, toggle, uncover, showNode])

  return (
    <div className="tree-stage-frame">
      <canvas className="tree-dots" ref={camera.canvas} aria-hidden="true" />
      <div className="tree-stage" ref={stage} aria-label={t('view-calls')}>
        <div className={layout.isUpright ? 'tree-world tree-world--upright' : 'tree-world'} ref={camera.world}>
          <LaneBands layout={layout} labels={camera.labels} />
          <TreeLines lines={lines} chosen={shownFlows} lit={lit} faded={faded} focus={mark} gone={goneEdges} isSearching={search.isSearching} />
          {layout.nodes.map((node) => {
            const { x, y } = placeOf(node.id, node)
            return <CallNode key={node.id} node={node} graph={graph} x={x} y={y} detail={nodeDetail(graph, node, module)} change={changes.get(node.file) ?? null} faded={faded.has(node.id)} gone={goneNodes.has(node.id)} picked={node.id === picked} found={markOf(node.id)} filter={flowFilter} actions={actions} />
          })}
          <CenterNode file={file} tree={tree} place={placeOf(centerId, layout.center)} change={changes.get(file) ?? null} faded={found !== null && !found.has(centerId)} found={markOf(centerId)} wasDragged={wasDragged} onGrab={actions.grab} />
        </div>
      </div>
      <NodeSearch search={search} />
      <ZoomTools camera={camera} moved={moves.size > 0} onArrange={reset} />
    </div>
  )
}
