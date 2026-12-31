import { useCallback, useMemo, useState } from 'react'
import type { CallGraph } from './callGraph'

export type FlowScope = 'node' | 'all' | 'picked'

export interface FlowNode {
  title: string
  flows: number[]
}

interface OpenWindow {
  graph: CallGraph
  scope: FlowScope
  node: FlowNode | null
}

export const manyFlows = 3

export function useFlowWindow(graph: CallGraph, chosen: ReadonlySet<number>) {
  const [open, setOpen] = useState<OpenWindow | null>(null)
  const [hovered, setHovered] = useState<{ graph: CallGraph; flow: number } | null>(null)
  const node = open?.graph === graph ? open.node : null
  const wanted = open?.scope ?? 'all'
  const scope = wanted === 'node' && node === null ? 'all' : wanted
  const preview = open && hovered?.graph === graph ? hovered.flow : null
  const shownFlows = useMemo(() => (preview === null ? chosen : new Set([preview])), [preview, chosen])
  const showNode = useCallback((next: FlowNode) => setOpen({ graph, scope: 'node', node: next }), [graph])
  const showAll = useCallback(() => setOpen({ graph, scope: 'all', node: null }), [graph])
  const chooseScope = (next: FlowScope) => setOpen((current) => current && { ...current, scope: next })
  const hover = useCallback((flow: number | null) => setHovered(flow === null ? null : { graph, flow }), [graph])
  const close = useCallback(() => {
    setOpen(null)
    setHovered(null)
  }, [])
  return { isOpen: open !== null, node, scope, preview, shownFlows, showNode, showAll, chooseScope, hover, close }
}

export type FlowWindowState = ReturnType<typeof useFlowWindow>
