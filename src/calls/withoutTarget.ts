import type { CallWithoutTarget } from './callTreeTypes'

export interface MissingFunction {
  name: string
  reason: CallWithoutTarget['reason']
  text: string
  lines: number[]
}

export function missingFunctions(calls: CallWithoutTarget[]): MissingFunction[] {
  const found = new Map<string, MissingFunction>()
  for (const { name, reason, text, line } of calls) {
    if (reason === 'member') continue
    const key = `${reason} ${name}`
    const known = found.get(key) ?? { name, reason, text, lines: [] }
    if (!known.lines.includes(line)) known.lines.push(line)
    found.set(key, known)
  }
  return [...found.values()].sort((one, other) => Number(other.reason === 'missing') - Number(one.reason === 'missing'))
}
