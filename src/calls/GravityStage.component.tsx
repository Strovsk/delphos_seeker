import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FileGraph } from './fileGraphTypes'
import { GravityField } from './gravityField'
import { fileTitle } from './nodeDetail'
import { t } from './texts'

interface GravityStageProps {
  graph: FileGraph
  file: string | null
  children: ReactNode
  onFocus: (file: string) => void
}

export function GravityStage({ graph, file, children, onFocus }: GravityStageProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const focus = useRef(onFocus)
  focus.current = onFocus
  const known = graph

  useEffect(() => {
    if (!canvas.current) return undefined
    const field = new GravityField(canvas.current, known, file, { onHover: setHovered, onPick: (next) => focus.current(next) })
    return () => field.stop()
  }, [known, file])

  return (
    <>
      <div className="level-bar">
        <span className="dx-dim">{t('gravity-hint', { files: known.files.length, links: known.links.length })}</span>
        <span className="dx-panel__space" />
        {children}
      </div>
      <div className="tree-stage-frame">
        <canvas className="gravity" ref={canvas} aria-label={t('call-view-gravity')} />
        {hovered && <span className="gravity__name"><strong>{fileTitle(hovered)}</strong> {hovered}</span>}
      </div>
    </>
  )
}
