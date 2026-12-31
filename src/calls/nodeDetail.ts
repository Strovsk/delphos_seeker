import type { CallModule } from './callTreeTypes'
import { fileName, folderOf } from './names'
import type { CallGraph } from './callGraph'
import { roleText } from './modules'
import type { TreeNode } from './treeModel'

export function fileTitle(file: string): string {
  const name = fileName(file).replace('.component.', '.')
  const folder = fileName(folderOf(file))
  return name.startsWith('index.') && folder ? `${folder}/${name}` : name
}

export function shortName(name: string, file: string): string {
  const className = `${fileName(file).split('.')[0]}::`
  return name.startsWith(className) ? name.slice(className.length) : name
}

export function nodeDetail(graph: CallGraph, node: TreeNode, module: CallModule | null): string {
  const functions = node.functions.map((id) => graph.data.functions[id])
  const names = [...new Set(functions.map((item) => shortName(item.name, item.file)).filter(Boolean))]
  const role = functions[0] ? roleText(functions[0], module) : ''
  const baseName = fileName(node.file).split('.')[0]
  const repeatsFile = names.length === 0 || (names.length === 1 && names[0] === baseName)
  if (repeatsFile) return role
  return names.join(', ')
}
