import { Icon } from './Icon.component'

export function FlowCheck({ isOn, isPart = false }: { isOn: boolean; isPart?: boolean }) {
  return (
    <span className={isOn || isPart ? 'flow-check flow-check--on' : 'flow-check'}>
      {isOn && <Icon name="check" size={12} weight={1.6} />}
      {!isOn && isPart && <i className="flow-check__part" />}
    </span>
  )
}
