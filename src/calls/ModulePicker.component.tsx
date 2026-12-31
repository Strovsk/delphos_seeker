import type { CallFunction, CallModule } from './callTreeTypes'
import { Icon } from './Icon.component'
import { t } from './texts'
import { MenuPopover } from './MenuPopover.component'
import { ModuleLogo } from './ModuleLogo.component'
import { allModules, fitsModule, moduleNames, type ModuleChoice } from './modules'

interface ModulePickerProps {
  choice: ModuleChoice
  detected: CallModule | null
  functions: CallFunction[]
  onChoose: (choice: ModuleChoice) => void
}

export function ModulePicker({ choice, detected, functions, onChoose }: ModulePickerProps) {
  const detectedName = detected ? moduleNames[detected] : t('module-unknown')
  const nameOf = (item: ModuleChoice) => (item === 'auto' || item === 'none' ? t(`module-${item}`) : moduleNames[item])
  const fits = choice === 'auto' || choice === 'none' || fitsModule(functions, choice)
  const noteOf = (item: ModuleChoice) => {
    if (item === 'auto') return detectedName
    if (item === 'none') return t('module-none-hint')
    if (item === detected) return t('module-detected')
    return fitsModule(functions, item) ? '' : t('module-mismatch')
  }
  const moduleOf = (item: ModuleChoice) => (item === 'auto' ? detected : item === 'none' ? null : item)
  const choices: ModuleChoice[] = ['auto', ...allModules, 'none']
  const label = (
    <>
      <span className="flow-chip__hint">{t('module')}</span>
      <ModuleLogo module={moduleOf(choice)} size={14} />
      {nameOf(choice)}
      {choice === 'auto' && <small>({detectedName})</small>}
      {!fits && <small className="flow-chip__warning">{t('module-mismatch')}</small>}
      <Icon name="chevronDown" size={13} />
    </>
  )
  return (
    <MenuPopover className={fits ? 'flow-chip' : 'flow-chip flow-chip--warning'} title={t('module-tip')} label={label}>
      {(close) => (
        <span role="listbox" aria-label={t('module-tip')}>
          {choices.map((item) => (
            <button
              key={item}
              type="button"
              role="option"
              aria-selected={item === choice}
              className="menu-option"
              onClick={() => {
                onChoose(item)
                close()
              }}
            >
              <ModuleLogo module={moduleOf(item)} />
              <span className="dx-cut">{nameOf(item)}</span>
              <small>{noteOf(item)}</small>
            </button>
          ))}
        </span>
      )}
    </MenuPopover>
  )
}
