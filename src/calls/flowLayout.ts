import type { TreeLayout, TreeOptions } from './treeModel'

export function layoutWithFlow(build: (options: TreeOptions) => TreeLayout, options: TreeOptions, still: TreeLayout, chosen: ReadonlySet<number>): TreeLayout {
  if (chosen.size === 0) return still
  const kept = new Set(still.nodes.map(({ file }) => file))
  const next = build({ ...options, chosen, kept, held: still.places })
  const hasNewFile = next.nodes.some(({ file }) => !kept.has(file) && file !== '')
  return hasNewFile ? { ...next, isHeld: true } : still
}
