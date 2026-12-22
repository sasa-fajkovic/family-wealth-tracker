export function plainAmount(text: string) {
  if (/^[-−]?\d{1,3}(?:\.\d{3})+,\d*$/.test(text)) return text.replace(/\./g, '')
  if (/^[-−]?\d{1,3}(?:,\d{3})+\.\d*$/.test(text)) return text.replace(/,/g, '')
  return text
}

export function pastedAmount(text: string) {
  const plain = text.replace(/€|EUR/gi, '').trim().replace(/^([-−])\s+/, '$1').replace(/(\d)\s(?=\d{3}(?:\D|$))/g, '$1')
  return /^[-−]?\d{1,3}(?:(?:\.\d{3}){2,}|(?:,\d{3}){2,})$/.test(plain) ? plain.replace(/[.,]/g, '') : plainAmount(plain)
}
