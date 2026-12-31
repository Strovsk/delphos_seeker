import { useEffect, useState } from 'react'

export function useEditorTheme(): string {
  const [theme, setTheme] = useState(document.body.className)
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(document.body.className))
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return theme
}
