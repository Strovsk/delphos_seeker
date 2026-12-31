import { CallTree } from './CallTree.component'
import type { ChangedFile } from './changedFile'
import { FailedMessage } from './FailedMessage.component'
import { fileName } from './names'
import { ReadingMessage } from './ReadingMessage.component'
import { t } from './texts'
import { useCallTree } from './useCallTree'
import type { CallView } from './ViewPicker.component'

interface CallTreeViewProps {
  path: string
  file: string
  version: number
  changed: ChangedFile[]
  view: CallView
  onView: (view: CallView) => void
  onOpen: (file: string) => void
  onFocus: (file: string) => void
}

export function CallTreeView({ path, file, version, changed, view, onView, onOpen, onFocus }: CallTreeViewProps) {
  const { answer, error, reading, retry } = useCallTree(path, file, version)
  if (error) return <FailedMessage error={error} onRetry={retry} />
  if (!answer) return <ReadingMessage title={t('tree-reading')} />
  if (answer.problem || !answer.calls) {
    const problem = answer.problem ?? 'outside'
    return (
      <div className="call-message">
        <strong>{t(`tree-${problem}`)}</strong>
        <p>{t(`tree-${problem}-hint`, { name: fileName(answer.file) })}</p>
        {problem !== 'unavailable' && <button type="button" className="dx-chip" onClick={() => onView('gravity')}>{t('gravity-see')}</button>}
      </div>
    )
  }
  return (
    <>
      {reading && <span className="call-tree__reading" role="status">{t('tree-refreshing')}</span>}
      <CallTree path={path} file={answer.file} calls={answer.calls} detected={answer.module} changed={changed} view={view} onView={onView} onOpen={onOpen} onFocus={onFocus} />
    </>
  )
}
