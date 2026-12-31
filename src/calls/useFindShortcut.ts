import { useEffect, type RefObject } from 'react'

export function useFindShortcut(area: RefObject<HTMLElement | null>, onFind: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isFind = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f'
      const isVisible = area.current !== null && area.current.offsetParent !== null
      if (!isFind || !isVisible) return
      event.preventDefault()
      onFind()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [area, onFind])
}
