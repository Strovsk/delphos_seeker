import dictionary from './en.json'

const texts: Record<string, string> = dictionary

export function t(key: string, values: Record<string, string | number> = {}): string {
  let text = texts[key] ?? key
  for (const [name, value] of Object.entries(values)) text = text.replaceAll(`{${name}}`, String(value))
  return text
}
