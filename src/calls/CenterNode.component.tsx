import type { PointerEvent } from 'react'
import type { ChangedFile } from './changedFile'
import { t } from './texts'
import { Glyph } from './Glyph.component'
import { FileIcon } from './FileIcon.component'
import { fileName } from './names'
import { FlowDots } from './FlowDots.component'
import { fileTitle } from './nodeDetail'
import type { FoundMark } from './CallNode.component'
import type { Point } from './useNodeMoves'
import type { TreeState } from './useTreeState'
import { centerId, centerWidth } from './treeModel'

interface CenterNodeProps {
  file: string
  tree: TreeState
  place: Point
  change: ChangedFile | null
  faded: boolean
  found: FoundMark
  wasDragged: () => boolean
  onGrab: (id: string, event: PointerEvent<HTMLElement>) => void
}

export function CenterNode({ file, tree, place, change, faded, found, wasDragged, onGrab }: CenterNodeProps) {
  const { layout, graph, functions, hiddenFunctions, functionName, chooseFunction, picked, pick, flowWindow, flowFilter } = tree
  const { height } = layout.center
  const name = fileName(file)
  const classes = ['call-node', 'call-node--center']
  if (faded) classes.push('call-node--faded')
  if (found !== 'none') classes.push(`call-node--${found}`)
  const style = { width: centerWidth, height, transform: `translate(${place.x - centerWidth / 2}px, ${place.y - height / 2}px)` }
  const choose = (chosen: string) => {
    if (!wasDragged()) chooseFunction(functionName === chosen ? null : chosen)
  }
  const show = () => {
    if (!wasDragged()) pick(centerId)
  }
  return (
    <div className={classes.join(' ')} data-node={centerId} style={style} onPointerDown={(event) => onGrab('center', event)}>
      <span className="call-node__badge" role="img" title={t('node-opened')} aria-label={t('node-opened')}>
        <Glyph name="focus" size={14} weight={1.6} />
      </span>
      <button type="button" className="call-node__title" title={file} aria-pressed={picked === centerId} onClick={show}>
        <FileIcon name={name} size={18} />
        <strong className="dx-cut">{fileTitle(file)}</strong>
        {change && <b className={`mono file-ink--${change.status}`}>{change.status}</b>}
      </button>
      {functions.map((item) => {
        const isOn = item.name === functionName
        return (
          <button key={item.id} type="button" className={isOn ? 'call-function call-function--on' : 'call-function'} title={t('function-tip', { name: item.name })} aria-pressed={isOn} onClick={() => choose(item.name)}>
            <i>ƒ</i>
            <span className="dx-cut">{item.shownName}</span>
            {graph.flows.length > 1 && <FlowDots graph={graph} flows={item.flows} functions={[item.id]} filter={flowFilter} wasDragged={wasDragged} onShowAll={(flows) => flowWindow.showNode({ title: item.shownName, flows })} />}
          </button>
        )
      })}
      {hiddenFunctions > 0 && <span className="call-function call-function--rest">{t('function-rest', { count: hiddenFunctions })}</span>}
    </div>
  )
}
