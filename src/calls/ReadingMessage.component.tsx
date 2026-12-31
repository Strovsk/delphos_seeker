import { useEffect, useState } from 'react'
import type { ReadProgress } from './protocol'
import { t } from './texts'

export function ReadingMessage({ title }: { title: string }) {
  const [progress, setProgress] = useState<ReadProgress | null>(null)
  useEffect(() => window.delphos.onProgress(setProgress), [])
  const isCounting = progress !== null && progress.total > 0
  return (
    <div className="call-message" role="status">
      <span className="call-message__spinner" />
      <strong>{title}</strong>
      <p>{isCounting ? t('tree-progress', { ...progress }) : t('tree-reading-hint')}</p>
    </div>
  )
}
