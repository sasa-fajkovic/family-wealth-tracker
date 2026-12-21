import type { CartesianScaleOptions } from 'chart.js'
import { Chart } from 'chart.js/auto'
import { drawCharts } from './drawCharts'

Chart.defaults.font.weight = 500
Chart.defaults.font.size = 12
Chart.defaults.plugins.legend.labels.usePointStyle = true
Chart.defaults.plugins.legend.labels.pointStyle = 'circle'
Chart.defaults.plugins.legend.labels.boxWidth = 8
Chart.defaults.plugins.legend.labels.boxHeight = 8
Chart.defaults.plugins.legend.labels.padding = 16
Chart.defaults.elements.bar.borderRadius = 5
Chart.defaults.elements.line.cubicInterpolationMode = 'monotone'
Chart.defaults.elements.line.borderWidth = 2.5
Chart.defaults.elements.point.radius = 1.8
Chart.defaults.elements.point.hoverRadius = 5

Chart.defaults.scale.grid.drawTicks = false
Chart.defaults.scale.ticks.padding = 8
if (Chart.defaults.animation) Chart.defaults.animation.duration = 0
Chart.register(drawCharts)
Chart.defaults.plugins.tooltip.usePointStyle = true
Chart.defaults.plugins.tooltip.titleMarginBottom = 8
Chart.defaults.plugins.tooltip.bodySpacing = 6
Chart.defaults.elements.point.hitRadius = 9
Chart.defaults.elements.point.hoverBorderWidth = 3
Chart.defaults.elements.bar.borderSkipped = false
Chart.defaults.elements.arc.borderRadius = 4
Chart.defaults.elements.arc.spacing = 2
Chart.register({
  id: 'householdCharts',
  beforeLayout(chart) {
    const x = chart.scales.x
    const y = chart.scales.y
    if (!x || !y) return
    if (y.type === 'linear' && x.type === 'category') {
      const horizontal = x.options as CartesianScaleOptions
      const vertical = y.options as CartesianScaleOptions
      vertical.ticks.maxTicksLimit = 6
      horizontal.grid.display = false
      horizontal.ticks.maxTicksLimit = Math.min(horizontal.ticks.maxTicksLimit ?? 10, Math.max(2, Math.floor(chart.width / 102)))
    }
  },
})
