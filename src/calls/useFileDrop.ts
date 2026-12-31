import { useEffect } from 'react'
import { send } from './bridge'

export function useFileDrop(): void {
  useEffect(() => {
    const onDragOver = (event: DragEvent) => event.preventDefault()
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      const list = event.dataTransfer?.getData('application/vnd.code.uri-list') || event.dataTransfer?.getData('text/uri-list')
      const uri = list?.split(/\r?\n/).find((line) => line && !line.startsWith('#'))
      if (uri) send({ type: 'drop', uri })
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])
}
