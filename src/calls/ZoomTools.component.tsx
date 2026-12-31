import { t } from './texts'
import type { TreeCamera } from './useTreeCamera'

export function ZoomTools({ camera, moved, onArrange }: { camera: TreeCamera; moved: boolean; onArrange: () => void }) {
  return (
    <div className="zoom-tools">
      {moved && <button type="button" className="flow-chip" title={t('arrange-tip')} onClick={onArrange}>{t('arrange')}</button>}
      <span className="zoom-tools__group" role="group" aria-label={t('zoom')}>
        <button type="button" title={t('zoom-out')} aria-label={t('zoom-out')} disabled={!camera.canZoomOut} onClick={camera.zoomOut}>−</button>
        <button type="button" className="zoom-tools__percent" title={t('zoom-reset')} onClick={camera.zoomReset}>{camera.percent}%</button>
        <button type="button" title={t('zoom-in')} aria-label={t('zoom-in')} disabled={!camera.canZoomIn} onClick={camera.zoomIn}>+</button>
        <button type="button" title={t('zoom-fit')} aria-label={t('zoom-fit')} onClick={camera.fit}>
          <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
        </button>
      </span>
    </div>
  )
}
