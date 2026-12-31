import type { CallGraph } from './callGraph'

export function flowPath(graph: CallGraph, flow: number, functions: number[]): string[] {
  const { roots } = graph.flows[flow]
  const { data, flowsOfCall, outgoing } = graph
  const targets = new Set(functions)
  const before = new Map<number, number | null>(roots.map((root) => [root, null]))
  const pending = [...roots]
  for (let at = 0; at < pending.length && !targets.has(pending[at]); at += 1) {
    for (const call of outgoing[pending[at]]) {
      const next = data.calls[call].to
      if (before.has(next) || !flowsOfCall[call].includes(flow)) continue
      before.set(next, pending[at])
      pending.push(next)
    }
  }
  const files: string[] = []
  let id = pending.find((item) => targets.has(item)) ?? null
  while (id !== null) {
    const { file } = data.functions[id]
    if (files[0] !== file) files.unshift(file)
    id = before.get(id) ?? null
  }
  return files
}
