import { useCallback, type ReactNode } from 'react'
import { FailedMessage } from './FailedMessage.component'
import { GravityStage } from './GravityStage.component'
import { ReadingMessage } from './ReadingMessage.component'
import { t } from './texts'
import { useReply } from './useReply'

interface GravityViewProps {
  root: string
  file: string | null
  version: number
  children: ReactNode
  onFocus: (file: string) => void
}

export function GravityView({ root, file, version, children, onFocus }: GravityViewProps) {
  const ask = useCallback(() => window.delphos.graph(root), [root])
  const { data, error, retry } = useReply(ask, version)
  if (data && data.files.length > 0) return <GravityStage graph={data} file={file} onFocus={onFocus}>{children}</GravityStage>
  return (
    <>
      <div className="level-bar">
        <span className="dx-panel__space" />
        {children}
      </div>
      {error && <FailedMessage error={error} onRetry={retry} />}
      {!error && !data && <ReadingMessage title={t('gravity-reading')} />}
      {!error && data && <div className="call-message"><strong>{t('gravity-empty')}</strong></div>}
    </>
  )
}
