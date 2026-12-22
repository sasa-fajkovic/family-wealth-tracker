import type { Chart, Plugin } from 'chart.js'

const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
const reveals = new WeakMap<Chart, { start: number; frame: number; clipped: boolean }>()

function reveal({ ctx, height, chartArea: { left, right } }: Chart, progress: number) {
  ctx.beginPath()
  ctx.rect(0, 0, left - 6 + (right - left + 12) * progress, height)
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
