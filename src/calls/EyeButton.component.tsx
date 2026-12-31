import { t } from './texts'
import { Glyph } from './Glyph.component'
import type { TreeState } from './useTreeState'

export function EyeButton({ tree }: { tree: TreeState }) {
  const { hasHighlight, hidesRest, setHidesRest } = tree
  const restTip = hidesRest ? 'rest-show' : 'rest-hide'
  const tip = t(hasHighlight ? restTip : 'rest-none')
  return (
    <button type="button" className={hidesRest ? 'flow-eye flow-eye--on' : 'flow-eye'} title={tip} aria-label={t('rest-hide')} aria-pressed={hidesRest} disabled={!hasHighlight} onClick={() => setHidesRest(!hidesRest)}>
      <Glyph name={hidesRest ? 'hidden' : 'preview'} size={17} weight={1.6} />
    </button>
  )
}
