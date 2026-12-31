import { useEffect, useState } from 'react'
import { Icon } from './Icon.component'
import { t } from './texts'

const shownMs = 1500

export function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState<string | null>(null)
  const isCopied = copied === path
  const text = t(isCopied ? 'info-copied' : 'info-copy')

  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(null), shownMs)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    await navigator.clipboard.writeText(path)
    setCopied(path)
  }
  return (
    <button type="button" className={isCopied ? 'node-copy node-copy--done' : 'node-copy'} title={text} aria-label={text} onClick={copy}>
      <Icon name={isCopied ? 'check' : 'copy'} size={13} />
    </button>
  )
}
