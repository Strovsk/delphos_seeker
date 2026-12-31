import { t } from './texts'

export type CallView = 'tree' | 'lanes' | 'gravity'

const drawings: Record<CallView, string> = {
  tree: 'M3 12h5M8 12c4 0 3-7 8-7M8 12h8M8 12c4 0 3 7 8 7M16 3h5v4h-5zM16 10h5v4h-5zM16 17h5v4h-5z',
  gravity: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5 3.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM19.500 6a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM7 17.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM6.200 6.200l3.600 3.600M18.200 8.200l-3.400 2.400M8 17.800l2.500-3.200',
  lanes: 'M9 3h6v4H9zM3 10h6v4H3zM15 10h6v4h-6zM9 17h6v4H9zM12 7l-6 3M12 7l6 3M6 14l6 3M18 14l-6 3'
}
const views: CallView[] = ['tree', 'lanes', 'gravity']

export function ViewPicker({ view, onChoose }: { view: CallView; onChoose: (view: CallView) => void }) {
  return (
    <span className="dx-segments call-views" role="group" aria-label={t('call-view')}>
      {views.map((item) => (
        <button key={item} type="button" className={item === view ? 'dx-segment dx-segment--on' : 'dx-segment'} aria-pressed={item === view} title={t(`call-view-${item}-tip`)} onClick={() => onChoose(item)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d={drawings[item]} /></svg>
          {t(`call-view-${item}`)}
        </button>
      ))}
    </span>
  )
}
