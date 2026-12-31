import type { RefObject } from 'react'
import type { TreeLayout } from './treeModel'

const beyond = 4000

export function LaneBands({ layout, labels }: { layout: TreeLayout; labels: RefObject<HTMLDivElement | null> }) {
  if (layout.lanes.length === 0) return null
  return (
    <>
      <div className="lane-bands" style={{ left: -beyond, width: layout.width + beyond * 2 }} aria-hidden="true">
        {layout.lanes.map(({ name, y, height }) => <i key={y} title={name} style={{ top: y, height }} />)}
      </div>
      <div className="lane-labels" ref={labels}>
        {layout.lanes.map(({ name, y, height }) => <span key={y} style={{ top: y, height }}><b title={name}>{name}</b></span>)}
      </div>
    </>
  )
}
