import { useCallback, useEffect, useState } from 'react'
import type { Reply } from './protocol'

export function useReply<Data>(ask: () => Promise<Reply<Data>>, version: number) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setReading(true)
    ask().then((reply) => {
      if (!active) return
      setReading(false)
      setError(reply.ok ? null : reply.error)
      if (reply.ok) setData(reply.data)
    })
    return () => {
      active = false
    }
  }, [ask, version, attempt])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  return { data, error, reading, retry }
}
