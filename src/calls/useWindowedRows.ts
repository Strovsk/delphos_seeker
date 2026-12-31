import { useCallback, useLayoutEffect, useRef, useState } from 'react'

const extraRows = 12

export function useWindowedRows(count: number, rowHeight: number) {
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 800 })
  const read = useCallback(() => {
    const element = scroller.current
    if (!element) return
    const top = Math.floor(element.scrollTop / rowHeight) * rowHeight
    const height = element.clientHeight
    setView((current) => (current.top === top && current.height === height ? current : { top, height }))
  }, [rowHeight])

  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return undefined
    const observer = new ResizeObserver(read)
    observer.observe(element)
    read()
    return () => observer.disconnect()
  }, [read])

  const first = Math.max(0, Math.floor(view.top / rowHeight) - extraRows)
  const start = Math.min(first, Math.max(0, count - 1))
  const visible = Math.ceil(view.height / rowHeight) + extraRows * 2
  const end = Math.min(count, start + visible)
  const showRow = useCallback(
    (index: number) => {
      const element = scroller.current
      if (!element) return
      const top = index * rowHeight
      const isAbove = top < element.scrollTop
      const isBelow = top + rowHeight > element.scrollTop + element.clientHeight
      if (isAbove || isBelow) element.scrollTop = Math.max(0, top - element.clientHeight / 2)
    },
    [rowHeight]
  )
  return { scroller, onScroll: read, start, end, showRow }
}
