export interface ChartTokens {
  grid: string
  tick: string
  tooltipBg: string
  tooltipTitle: string
  tooltipBody: string
  tooltipBorder: string
  totalLine: string
}

export function getChartTokens(dark: boolean): ChartTokens {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue('--' + name).trim()
  return {
    grid: token('wt-text') + (dark ? '19' : '15'),
    tick: token('wt-text-muted'),
    tooltipBg: token('wt-surface'),
    tooltipTitle: token('wt-text'),
    tooltipBody: token('wt-text'),
    tooltipBorder: token('wt-text-muted') + '45',
    totalLine: token('chart-main'),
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
