import type { LineKind } from '../utils/budgetAmounts.ts'

const palette = ['main', 'fund', 'out', 'gold', 'rest', 'pink', 'blue', 'in']

const income = ['in', 'rest', 'blue', 'main']

export function planColor(name: string, section?: string) {
  const colors = section === 'income' ? income : palette
  return chartTone(colors[slot(name, colors.length)])
}

const chartTone = (tone: string) => 'var(--chart-' + tone + ')'

export const kindColors: Record<LineKind, string> = { income: chartTone('in'), cost: chartTone('out'), pocket: chartTone('fund'), wealth: chartTone('blue') }

function slot(name: string, count: number) {
  let index = 0
  for (const char of name.trim().toLowerCase()) index = (Math.imul(index, 31) + char.charCodeAt(0)) >>> 0
  return index % count
}

const incomeTones = ['in', 'blue', 'gold', 'fund', 'rest', 'pink']
const pocketTones = ['fund', 'blue', 'pink', 'gold', 'in', 'main']

export function distinctColors(names: string[], kind: 'income' | 'pockets') {
  const tones = kind === 'income' ? incomeTones : pocketTones
  const result = new Map<string, string>()
  const used = new Set<number>()
  for (const name of Array.from(new Set(names)).sort()) {
    if (used.size === tones.length) used.clear()
    let index = slot(name, tones.length)
    while (used.has(index)) index = (index + 1) % tones.length
    used.add(index)
    result.set(name, chartTone(tones[index]))
  }
  return (name: string) => result.get(name) ?? planColor(name, kind)
}

interface Pocket { name: string; icon_color?: string }

export function pocketColors(rows: Pocket[]) {
  const color = distinctColors(rows.map(row => row.name), 'pockets')
  return (row: Pocket) => row.icon_color ?? color(row.name)
}
