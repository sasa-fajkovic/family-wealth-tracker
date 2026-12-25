import type { Locator } from '@playwright/test'

export function drawnLine(card: Locator) {
  return card.locator('.house-spark path[stroke]').last().evaluate((line: SVGPathElement) => {
    const length = line.getTotalLength()
    return Array.from({ length: 101 }, (_, i) => {
      const { x, y } = line.getPointAtLength(length * i / 100)
      return { x, y: Math.round(y * 10) / 10 }
    })
  })
}
