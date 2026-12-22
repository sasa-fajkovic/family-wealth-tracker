const words = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

export function startsWords(query: string, ...names: (string | undefined)[]) {
  const known = words(names.join(' '))
  return words(query).every(part => known.some(word => word.startsWith(part)))
}
