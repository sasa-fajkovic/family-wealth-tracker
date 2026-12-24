import {
  CategoryScale, Chart, DomPlatform, Filler, LinearScale, LineController, LineElement, PointElement, Tooltip, type CartesianScaleOptions,
} from 'chart.js'
import { plannedMarkerPlugin } from '../utils/plannedChart'
import { drawCharts } from './drawCharts'

export { Line } from 'vue-chartjs'

const measure = DomPlatform.prototype.getMaximumSize

DomPlatform.prototype.getMaximumSize = function (canvas, width, height, aspectRatio) {
  const size = measure.call(this, canvas, width, height, aspectRatio)
  return { width: Math.floor(size.width), height: Math.floor(size.height) }
}

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Filler, Tooltip)
Chart.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--type').trim() || 'system-ui, sans-serif'
Chart.defaults.font.weight = 500
Chart.defaults.font.size = 12
Chart.defaults.scale.grid.drawTicks = false
Chart.defaults.scale.ticks.padding = 8
if (Chart.defaults.animation) Chart.defaults.animation.duration = 0
Chart.register(drawCharts)
Chart.defaults.plugins.tooltip.usePointStyle = true
Chart.defaults.plugins.tooltip.titleMarginBottom = 8
Chart.defaults.plugins.tooltip.bodySpacing = 6
const monthLimits = new WeakMap<Chart, number>()
Chart.register({
  id: 'householdCharts',
  beforeLayout(chart) {
    const { ticks } = chart.scales.x.options as CartesianScaleOptions
    const limit = monthLimits.get(chart) ?? ticks.maxTicksLimit ?? 10
    monthLimits.set(chart, limit)
    ticks.maxTicksLimit = Math.min(limit, Math.max(2, Math.floor(chart.width / 102)))
  },
})
Chart.register(plannedMarkerPlugin)
