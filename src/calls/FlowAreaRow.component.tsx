import { t } from './texts'
import { Icon } from './Icon.component'
import type { FlowArea } from './flowAreas'
import { FlowCheck } from './FlowCheck.component'

interface FlowAreaRowProps {
  area: FlowArea
  marked: number
  isOpen: boolean
  onMark: (isOn: boolean) => void
  onToggle: () => void
}

export function FlowAreaRow({ area, marked, isOpen, onMark, onToggle }: FlowAreaRowProps) {
  const count = area.flows.length
  const isFull = marked === count
  const isPart = marked > 0 && !isFull
  const name = area.isKind ? t(`entry-${area.name}`) : area.name
  const tip = t(isFull ? 'area-unmark' : 'area-mark', { count })
  return (
    <div className="flow-area">
      <button type="button" className="flow-area__mark" role="checkbox" aria-checked={isPart ? 'mixed' : isFull} aria-label={`${tip}: ${name}`} title={tip} onClick={() => onMark(!isFull)}>
        <FlowCheck isOn={isFull} isPart={isPart} />
      </button>
      <button type="button" className="flow-area__name" title={name} aria-expanded={isOpen} onClick={onToggle}>
        <span className={area.isKind ? 'dx-cut flow-area__kind' : 'dx-cut'}>{name}</span>
        <small>{marked > 0 ? t('area-marked', { marked, count }) : count}</small>
        <Icon name="chevronDown" size={14} weight={1.6} />
      </button>
    </div>
  )
}
