import { useCallback, useMemo, useState } from 'react'
import type { CallGraph } from './callGraph'

const none: ReadonlySet<string> = new Set()

export function useFlowChoice(graph: CallGraph) {
  const [chosenKeys, setChosenKeys] = useState(none)
  const keys = useMemo(() => graph.flows.map((flow) => `${flow.kind} ${flow.label} ${flow.entryFile}`), [graph])
  const chosen = useMemo(() => {
    const places = keys.flatMap((key, index) => (chosenKeys.has(key) ? [index] : []))
    return new Set(places)
  }, [keys, chosenKeys])
  const toggleFlow = useCallback((index: number) => {
    setChosenKeys((current) => {
      const next = new Set(current)
      const wasChosen = next.delete(keys[index])
      return wasChosen ? next : next.add(keys[index])
    })
  }, [keys])
  const markFlows = useCallback((indexes: number[], isOn: boolean) => {
    setChosenKeys((current) => {
      const next = new Set(current)
      for (const index of indexes) {
        if (isOn) next.add(keys[index])
        else next.delete(keys[index])
      }
      return next
    })
  }, [keys])
  const clearFlows = useCallback(() => setChosenKeys(none), [])
  return { chosen, toggleFlow, markFlows, clearFlows }
}
