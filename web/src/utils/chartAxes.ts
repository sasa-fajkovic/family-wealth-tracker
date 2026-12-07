export const flatTicks = { maxRotation: 0, autoSkip: true, autoSkipPadding: 12 } as const

export function legendLabels(phone: boolean) {
  return phone
    ? { font: { size: 10 }, boxWidth: 8, boxHeight: 8, boxPadding: 3, padding: 6 }
    : { font: { size: 12 }, boxWidth: 12, boxHeight: 12, boxPadding: 4 }
}
