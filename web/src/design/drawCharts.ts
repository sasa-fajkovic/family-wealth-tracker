import type { Chart, Plugin } from 'chart.js'

const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
const reveals = new WeakMap<Chart, { start: number; frame: number; clipped: boolean }>()

function reveal(chart: Chart, progress: number) {
  const { ctx, width, height, chartArea: { left, right, top, bottom } } = chart
  const meta = chart.getSortedVisibleDatasetMetas()[0]
  ctx.beginPath()
  if (['pie', 'doughnut', 'polarArea'].includes(meta.type)) {
    const x = (left + right) / 2
    const y = (top + bottom) / 2
    const angle = -Math.PI / 2
    ctx.moveTo(x, y)
    ctx.arc(x, y, Math.hypot(width, height), angle, angle + progress * 2 * Math.PI)
    ctx.closePath()
  } else if (meta.type === 'scatter' || meta.type === 'bubble') {
    ctx.rect(0, 0, width * progress, height)
  } else if (meta.type === 'bar' && meta.vScale) {
    const base = meta.vScale.getBasePixel()
    if (meta.vScale.isHorizontal()) ctx.rect(base * (1 - progress), 0, width * progress, height)
    else ctx.rect(0, base * (1 - progress), width, height * progress)
  } else {
    ctx.rect(0, 0, left - 6 + (right - left + 12) * progress, height)
  }
  ctx.clip()
}

export const drawCharts: Plugin = {
  id: 'drawHouseholdCharts',
  beforeDatasetsDraw(chart) {
    let state = reveals.get(chart)
    if (!state) {
      if (!chart.getSortedVisibleDatasetMetas().some(m => m.data.length)) return
      state = { start: performance.now(), frame: 0, clipped: false }
      reveals.set(chart, state)
    }
    if (state.start < 0) return
    const elapsed = (performance.now() - state.start) / 850
    if (motion.matches || elapsed >= 1 || !chart.getVisibleDatasetCount()) {
      state.start = -1
      return
    }
    if (!state.frame) {
      state.frame = requestAnimationFrame(() => {
        state.frame = 0
        chart.draw()
      })
    }
    chart.ctx.save()
    state.clipped = true
    reveal(chart, 1 - (1 - elapsed) ** 2)
  },
  afterDraw(chart) {
    const state = reveals.get(chart)
    if (state?.clipped) {
      chart.ctx.restore()
      state.clipped = false
    }
  },
  beforeEvent(chart, args) {
    const state = reveals.get(chart)
    if (state && state.start >= 0 && !args.replay && args.inChartArea) {
      state.start = -1
      args.changed = true
    }
  },
  afterDestroy(chart) {
    const state = reveals.get(chart)
    if (state?.frame) cancelAnimationFrame(state.frame)
    reveals.delete(chart)
  },
}
