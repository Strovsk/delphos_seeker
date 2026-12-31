import { Fragment } from 'react'
import { StepArrow } from './StepArrow.component'
import { t } from './texts'
import type { CallGraph } from './callGraph'
import { EntryGlyph } from './EntryGlyph.component'
import { FlowMark } from './FlowMark.component'
import { flowPath } from './flowPath'
import { fileTitle } from './nodeDetail'

const shownEnds = 3

function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[/:_-])/)
  return <>{parts.map((part, index) => <Fragment key={index}>{part}<wbr /></Fragment>)}</>
}

function PathSteps({ files }: { files: string[] }) {
  const isLong = files.length > shownEnds * 2 + 1
  const hidden = files.length - shownEnds * 2
  const start = isLong ? files.slice(0, shownEnds) : files
  const end = isLong ? files.slice(-shownEnds) : []
  const steps = [...start.map(fileTitle), ...(isLong ? [t('flow-path-more', { count: hidden })] : []), ...end.map(fileTitle)]
  return (
    <span className="flow-tip__steps">
      {steps.map((step, index) => (
        <Fragment key={index}>
          {index > 0 && <StepArrow />}
          <span className={index === steps.length - 1 ? 'flow-tip__step flow-tip__step--here' : 'flow-tip__step'}>{step}</span>
        </Fragment>
      ))}
    </span>
  )
}

interface FlowTipProps {
  graph: CallGraph
  flow: number
  place: number
  count: number
  functions: number[]
  isOn: boolean
}

export function FlowTip({ graph, flow, place, count, functions, isOn }: FlowTipProps) {
  const { kind, label, entryFile } = graph.flows[flow]
  const files = flowPath(graph, flow, functions)
  return (
    <span className="flow-tip">
      <span className="flow-tip__head">
        <FlowMark flow={flow} />
        <small>{t('flow-place', { at: place, count })}</small>
        <span className="flow-tip__kind">{t(`entry-${kind}`)}</span>
      </span>
      <span className="flow-tip__route">
        <EntryGlyph flow={graph.flows[flow]} />
        <strong><Breakable text={label} /></strong>
      </span>
      {entryFile !== label && <span className="flow-tip__file"><Breakable text={entryFile} /></span>}
      {files.length > 1 && (
        <span className="flow-tip__path">
          <small>{t('flow-path')}</small>
          <PathSteps files={files} />
        </span>
      )}
      <span className="flow-tip__hint">{t(isOn ? 'flow-unpick' : 'flow-pick')}</span>
    </span>
  )
}
