const keptEnd = 14

export function splitName(name: string): { start: string; end: string } {
  if (name.length <= keptEnd + 4) return { start: '', end: name }
  return { start: name.slice(0, -keptEnd), end: name.slice(-keptEnd) }
}

export function initials(author: string): string {
  const words = author.trim().split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? '?'
  const last = words.length > 1 ? words[words.length - 1][0] : (words[0]?.[1] ?? '')
  return `${first}${last}`.toUpperCase()
}

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function folderOf(path: string): string {
  const end = path.lastIndexOf('/')
  return end < 0 ? '' : path.slice(0, end)
}

export function susTags(...texts: string[]): string[] {
  const found = texts.flatMap((text) => text.match(/\bsus-\d{1,6}\b/gi) ?? [])
  return [...new Set(found.map((tag) => tag.toLowerCase()))]
}
