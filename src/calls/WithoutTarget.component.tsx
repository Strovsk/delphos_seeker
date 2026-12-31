import type { CallWithoutTarget } from './callTreeTypes'
import { t } from './texts'
import { Glyph } from './Glyph.component'
import { MenuPopover } from './MenuPopover.component'
import { missingFunctions } from './withoutTarget'

export function WithoutTarget({ file, calls }: { file: string; calls: CallWithoutTarget[] }) {
  const listed = missingFunctions(calls)
  const members = calls.filter((call) => call.reason === 'member').length
  if (listed.length === 0) return null
  const isPhp = file.endsWith('.php')
  const label = (
    <>
      <Glyph name="alert" size={13} />
      {listed.length}
    </>
  )
  const title = t(listed.length === 1 ? 'no-target-one' : 'no-target', { count: listed.length })
  return (
    <MenuPopover className="flow-chip flow-chip--warning" title={title} label={label}>
      {() => (
        <span className="no-target">
          <strong>{title}</strong>
          <span className="dx-dim">{t('no-target-hint')}</span>
          <span className="no-target__list">
            {listed.map(({ name, reason, text, lines }) => (
              <span key={`${reason} ${name}`} className="no-target__call">
                <code title={text}>{name}</code>
                <small>{t(lines.length === 1 ? 'no-target-line' : 'no-target-lines', { lines: lines.join(', '), reason: t(isPhp && reason === 'variable' ? 'no-target-untyped' : `no-target-${reason}`) })}</small>
              </span>
            ))}
          </span>
          {members > 0 && <span className="dx-dim">{t(members === 1 ? 'no-target-members-one' : 'no-target-members', { count: members })}</span>}
        </span>
      )}
    </MenuPopover>
  )
}
