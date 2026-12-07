import type { ActiveElement, Chart, ChartEvent, ChartOptions, TooltipItem } from 'chart.js'
import type { SummaryResponse } from '../types/index'
import { buildTooltipDefaults, getChartTokens } from '../theme/tokens'
import { compactFmt, eurFmt } from './formatters'
import { monthTicks, monthTooltipTitle } from './chartAxes'

export function trendLabels(summary: SummaryResponse) {
  return summary.months.map(month => month.slice(0, 7))
}

function setHoverCursor(event: ChartEvent, elements: ActiveElement[]) {
  const target = ((event.native as Event | undefined)?.target ?? null) as HTMLElement | null
  if (target && 'style' in target) target.style.cursor = elements.length > 0 ? 'pointer' : 'default'
}

export function trendChartOptions(dark: boolean, today: number, labels: string[], onPick: (month: string) => void): ChartOptions<'line'> {
  const tokens = getChartTokens(dark)
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    onHover: setHoverCursor,
    onClick: (event: ChartEvent, _elements: ActiveElement[], chart: Chart) => {
      const native = event.native as Event | undefined
      if (!native) return
      const hits = chart.getElementsAtEventForMode(native, 'nearest', { intersect: true }, true)
      const month = hits.length ? labels[hits[0].index] : undefined
      if (month) onPick(month)
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(tokens),
        callbacks: {
          title: monthTooltipTitle,
          label: (ctx: TooltipItem<'line'>) => ` ${eurFmt.format((ctx.parsed as { y: number }).y)}`,
        },
      },
      datalabels: { display: false },
      plannedMarker: { index: today, dark },
    },
    scales: {
      x: {
        grid: { color: tokens.grid },
        border: { display: false },
        ticks: { ...monthTicks, color: tokens.tick, font: { size: 11 }, maxTicksLimit: 8 },
      },
      y: {
        grid: { color: tokens.grid },
        border: { display: false },
        ticks: { color: tokens.tick, font: { size: 11 }, callback: value => compactFmt.format(value as number) },
      },
    },
  }
}
