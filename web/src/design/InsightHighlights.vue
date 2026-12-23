<script setup lang="ts">
import { ChartBar, ChartSpline } from '@lucide/vue'
import { formatEur, formatSignedEur } from '../utils/format'

export type HighlightView = 'trend' | 'period' | 'month'
export interface InsightMetric {
  label: string
  amount: number | null
  change?: boolean
  view?: HighlightView
}
defineProps<{ items: InsightMetric[] }>()
const active = defineModel<HighlightView>()
</script>

<template>
  <div class="summary-metrics">
    <dl class="highlights">
      <div v-for="item in items" :key="item.label" :class="{ active: !!item.view && active === item.view }">
        <dt>
          <button v-if="item.view && item.amount != null" type="button" :aria-pressed="active === item.view"
            :aria-label="item.view === 'trend' ? $t('showNetWorthTrend') : $t('explain') + ' ' + item.label.toLowerCase()"
            @click="active = item.view">{{ item.label }}
            <ChartSpline v-if="item.view === 'trend'" aria-hidden="true" />
            <ChartBar v-else aria-hidden="true" />
          </button>
          <template v-else>{{ item.label }}</template>
        </dt>
        <dd :class="{ up: item.change && (item.amount ?? 0) > 0, down: item.change && (item.amount ?? 0) < 0 }">
          {{ item.change && item.amount ? formatSignedEur(item.amount) : formatEur(item.amount) }}
        </dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.summary-metrics { container-type: inline-size; min-width: 0; }
.highlights { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .55rem; }
.highlights > div { background: var(--wt-hover); padding: .8rem clamp(.52rem,1.8cqi,1rem); border-radius: var(--wt-radius); display: grid; align-content: space-between; gap: .28rem; min-width: 0; }
.highlights > div { position: relative; }
.highlights:not(:has(button)) > div:first-child { background: var(--garden); }
.highlights > div.active { background: var(--wt-selected); }
.highlights button { display: flex; align-items: center; gap: .45rem; text-align: left; }
.highlights button::after { content: ''; position: absolute; inset: 0; border-radius: var(--wt-radius); }
.highlights button:hover::after, .highlights button:focus-visible::after { box-shadow: inset 0 0 0 2px var(--wt-accent); }
.highlights button svg { width: .98rem; height: .98rem; flex: none; }
.highlights button[aria-pressed=true] { color: var(--wt-accent); font-weight: 600; }
@container (max-width: 39rem) {
  .highlights button { gap: .3rem; }
  .highlights button svg { width: .82rem; height: .82rem; }
  .highlights > div:has(button) { min-height: 2.6rem; }
}
.highlights dt { font-weight: 500; font-size: .82rem; color: var(--wt-text-muted); line-height: 1.4; }
.highlights dd { font: var(--display-weight) clamp(1rem,3.35cqi,1.65rem)/1.2 var(--type); font-variant-numeric: tabular-nums; letter-spacing: -.03em; overflow-wrap: anywhere; }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
@container (max-width: 36rem) {
  .highlights > div { padding: .65rem; }
  .highlights dt { font-size: .765rem; }
}
@container (max-width: 32rem) {
  .highlights { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .highlights > div:last-child { grid-column: 1/-1; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; padding-block: .3rem; background: transparent; }
  .highlights > div:has(button):last-child { align-items: center; }
  .highlights dd { font-size: clamp(.9rem,5.25cqi,1.25rem); }
}
@container (max-width: 18rem) {
  .highlights { grid-template-columns: minmax(0,1fr); gap: .25rem; }
  .highlights > div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding-block: .45rem; }
}
</style>
