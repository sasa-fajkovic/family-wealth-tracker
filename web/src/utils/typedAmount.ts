export function plainAmount(text: string) {
  if (/^[-−]?\d{1,3}(?:\.\d{3})+,\d*$/.test(text)) return text.replace(/\./g, '')
  if (/^[-−]?\d{1,3}(?:,\d{3})+\.\d*$/.test(text)) return text.replace(/,/g, '')
  return text
}

export function pastedAmount(text: string) {
  const plain = text.replace(/€|EUR/gi, '').trim().replace(/^([-−])\s+/, '$1').replace(/(\d)\s(?=\d{3}(?:\D|$))/g, '$1')
  return /^[-−]?\d{1,3}(?:(?:\.\d{3}){2,}|(?:,\d{3}){2,})$/.test(plain) ? plain.replace(/[.,]/g, '') : plainAmount(plain)
}

export function amountCents(text: string) {
  const amount = text.trim().replace('−', '-')
  const plain = /^-?\d{1,3}(\.\d{3})+$/.test(amount) ? amount.replace(/\./g, '') : plainAmount(amount)
  const match = /^(-?)(\d+)(?:[.,](\d{0,2}))?$/.exec(plain)
  const cents = match ? Number(match[1] + match[2] + (match[3] ?? '').padEnd(2, '0')) : NaN
  return Number.isSafeInteger(cents) ? cents : NaN
}
