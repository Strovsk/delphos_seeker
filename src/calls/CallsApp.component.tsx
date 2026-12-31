import { useEffect, useState } from 'react'
import { send } from './bridge'
import { CallTreeView } from './CallTreeView.component'
import { GravityView } from './GravityView.component'
import type { PanelState } from './protocol'
import { t } from './texts'
import { useEditorTheme } from './useEditorTheme'
import { useFileDrop } from './useFileDrop'
import { useStoredState } from './useStoredState'
import { ViewPicker, type CallView } from './ViewPicker.component'

export function CallsApp({ state }: { state: PanelState }) {
  const { root, version, changed } = state
  const [file, setFile] = useState(state.file)
  const [view, setView] = useStoredState<CallView>('delphos.call-view', 'tree')
  const theme = useEditorTheme()
  useFileDrop()
  useEffect(() => setFile(state.file), [state.file, state.opened, root])

  if (!root) {
    return (
      <div className="call-message">
        <strong>{t('tree-folder')}</strong>
        <p>{t('tree-folder-hint')}</p>
      </div>
    )
  }
  const focusFromGravity = (next: string) => {
    setView('tree')
    setFile(next)
  }
  if (view === 'gravity') {
    return (
      <div className="call-tree" key={theme}>
        <GravityView root={root} file={file} version={version} onFocus={focusFromGravity}>
          <ViewPicker view={view} onChoose={setView} />
        </GravityView>
      </div>
    )
  }
  if (!file) {
    return (
      <div className="call-message">
        <strong>{t('tree-start')}</strong>
        <p>{t('tree-start-hint')}</p>
        <button type="button" className="dx-chip" onClick={() => setView('gravity')}>{t('gravity-see')}</button>
      </div>
    )
  }
  return (
    <CallTreeView key={`${theme} ${root}`} path={root} file={file} version={version} changed={changed} view={view} onView={setView} onOpen={(name) => send({ type: 'open', root, file: name })} onFocus={setFile} />
  )
}
