import { Chart as ChartJS, DomPlatform } from 'chart.js'

const measure = DomPlatform.prototype.getMaximumSize

DomPlatform.prototype.getMaximumSize = function (canvas, width, height, aspectRatio) {
  const size = measure.call(this, canvas, width, height, aspectRatio)
  return { width: Math.floor(size.width), height: Math.floor(size.height) }
}

ChartJS.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--type').trim() || 'system-ui, sans-serif'
