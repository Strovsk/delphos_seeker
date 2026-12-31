function plain(text: string): string {
  const unaccented = text.normalize('NFD').replace(/\p{M}/gu, '')
  return unaccented.toLowerCase().replace(/([a-z])\1+/g, '$1')
}

export function searchWords(search: string): (text: string) => boolean {
  const words = plain(search).split(/\s+/).filter(Boolean)
  return (text) => {
    const target = plain(text)
    return words.every((word) => target.includes(word))
  }
}
