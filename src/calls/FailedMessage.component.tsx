import { t } from './texts'

export function FailedMessage({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="call-message" role="alert">
      <strong>{t('tree-failed')}</strong>
      <p>{error}</p>
      <button type="button" className="dx-chip" onClick={onRetry}>{t('retry')}</button>
    </div>
  )
}
