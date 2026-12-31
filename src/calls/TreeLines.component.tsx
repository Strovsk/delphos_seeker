import { memo } from 'react'
import type { NodeFocus } from './nodeFocus'
import type { TreeLine } from './treeLines'

interface TreeLinesProps {
  lines: TreeLine[]
  chosen: ReadonlySet<number>
  lit: ReadonlySet<string>
  faded: ReadonlySet<string>
  focus: NodeFocus | null
  gone: ReadonlySet<string> | null
  isSearching: boolean
}

interface LineProps {
  id: string
  edge: string
  path: string
  color: string
  dashed: boolean
  wide: boolean
  opacity: number
}

const Line = memo(function Line({ id, edge, path, color, dashed, wide, opacity }: LineProps) {
  return <path data-line={id} data-edge={edge} d={path} stroke={color} className={wide ? 'tree-line-path tree-line-path--wide' : 'tree-line-path'} strokeDasharray={dashed ? '5 4' : undefined} opacity={opacity} />
})

export function TreeLines({ lines, chosen, lit, faded, focus, gone, isSearching }: TreeLinesProps) {
  const isWide = (line: TreeLine) => (focus ? focus.lines.has(line.key) : line.flow === null || lit.has(line.edge) || chosen.has(line.flow))
  const opacityOf = (line: TreeLine) => {
    const isOther = chosen.size > 0 && line.flow !== null && !chosen.has(line.flow)
    const isOut = focus ? !focus.lines.has(line.key) : isOther
    if (gone && (isOut || gone.has(line.edge))) return 0
    if (isSearching) return 0.18
    if (focus) return focus.lines.has(line.key) ? 0.95 : 0.1
    if (faded.has(line.node) || isOther) return 0.12
    return lit.size > 0 && !lit.has(line.edge) ? 0.4 : 0.9
  }
  return (
    <svg className="tree-lines" width="1" height="1" fill="none" aria-hidden="true">
      {lines.map((line) => <Line key={line.key} id={line.key} edge={line.edge} path={line.path} color={line.color} dashed={line.dashed} wide={isWide(line)} opacity={opacityOf(line)} />)}
    </svg>
  )
}
