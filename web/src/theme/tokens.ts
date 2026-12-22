export interface ChartTokens {
  grid: string
  tick: string
  legend: string
  tooltipBg: string
  tooltipTitle: string
  tooltipBody: string
  tooltipBorder: string
  totalLine: string
  scatterLiability: string
  scatterInflow: string
}

export function getChartTokens(dark: boolean): ChartTokens {
  const root = typeof document === 'undefined' ? null : document.documentElement
  if (root?.dataset.design) {
    const css = getComputedStyle(root)
    const token = (name: string) => css.getPropertyValue('--' + name).trim()
    const accent = token('chart-main')
    return {
      grid: token('wt-text') + (dark ? '19' : '15'),
      tick: token('wt-text-muted'),
      legend: token('wt-text'),
      tooltipBg: token('wt-surface'),
      tooltipTitle: token('wt-text'),
      tooltipBody: token('wt-text'),
      tooltipBorder: token('wt-text-muted') + '45',
      totalLine: accent,
      scatterLiability: token('chart-out'),
      scatterInflow: token('chart-in'),
    }
  }
  return dark
    ? {
        grid: '#27272a',
        tick: '#a1aaa8',
        legend: '#a1a1aa',
        tooltipBg: '#18181b',
        tooltipTitle: '#e4e4e7',
        tooltipBody: '#a1a1aa',
        tooltipBorder: '#3f3f46',
        totalLine: '#f4f4f5',
        scatterLiability: '#fb7185',
        scatterInflow: '#4ade80',
      }
    : {
        grid: '#e5e7eb',
        tick: '#6b7280',
        legend: '#374151',
        tooltipBg: '#ffffff',
        tooltipTitle: '#111827',
        tooltipBody: '#6b7280',
        tooltipBorder: '#e5e7eb',
        totalLine: '#111827',
        scatterLiability: '#f43f5e',
        scatterInflow: '#22c55e',
      }
}

export function buildTooltipDefaults(t: ChartTokens): Record<string, unknown> {
  return {
    backgroundColor: t.tooltipBg,
    titleColor: t.tooltipTitle,
    bodyColor: t.tooltipBody,
    borderColor: t.tooltipBorder,
    borderWidth: 1,
    padding: 12,
    cornerRadius: 6,
    caretSize: 5,
    displayColors: true,
    boxWidth: 10,
    boxHeight: 10,
    boxPadding: 4,
  }
}
