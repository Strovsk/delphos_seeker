import { useCallback, useMemo } from 'react'
import { useReply } from './useReply'

export function useCallTree(root: string, file: string, version: number) {
  const ask = useCallback(async () => {
    const reply = await window.delphos.calls(root, file)
    return reply.ok ? { ok: true as const, data: { file, ...reply.data } } : reply
  }, [root, file])
  const { data, error, reading, retry } = useReply(ask, version)
  return useMemo(() => ({ answer: data, error, reading, retry }), [data, error, reading, retry])
}
