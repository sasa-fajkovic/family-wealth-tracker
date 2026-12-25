<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDownRight, ArrowUpRight } from '@lucide/vue'
import type { IncomeHistory } from '../utils/income'
import { formatEur, formatMonth } from '../utils/format'
import ChartCard from '../components/ui/ChartCard.vue'
import InsightHighlights from './InsightHighlights.vue'
import IncomeChart from '../components/IncomeChart.vue'
import IncomeSources from '../components/IncomeSources.vue'

const props = defineProps<{
  history: IncomeHistory
  period: string | null
  future: boolean
}>()
defineEmits<{ select: [id: string]; reset: []; open: [month: string] }>()
const change = computed(() => {
  const { latest, previous } = props.history
  return latest === null || previous === null ? null : Math.round((latest - previous) * 100) / 100
})
const current = computed(() => formatMonth(props.history.chart.current_month, 'short'))
</script>

<template>
  <div class="income-panel">
    <ChartCard :title="$t('monthlyIncomeLabel')">
      <template #actions>
        <span class="period-label">{{ period }}</span>
      </template>
      <div class="income-panel-body">
        <InsightHighlights :items="[
          { label: $t('periodTotal'), amount: history.total },
          { label: $t('monthlyAverage'), amount: history.average },
          { label: current, amount: history.latest },
        ]" />
        <div v-if="history.noneSelected" class="income-disabled">
          <span>{{ $t(history.grouping === 'type' ? 'noCategoriesSelected' : 'noSourcesSelected') }}</span>
          <button type="button" class="wt-link-button wt-link-button-secondary" @click="$emit('reset')">{{ $t('showAll') }}</button>
        </div>
        <template v-else>
          <div class="income-context">
            <span>{{ $t('monthsRecordedCount', { recorded: history.recorded, count: history.end }, history.end) }}</span>
            <span v-if="change !== null" class="income-diff" :class="{ up: change > 0, down: change < 0 }">
              <ArrowUpRight v-if="change > 0" /><ArrowDownRight v-else-if="change < 0" />
              {{ change === 0 ? $t('unchanged') : (change > 0 ? '+' : '') + formatEur(change) }} {{ $t('vsLastMonth') }}
            </span>
          </div>
          <IncomeChart :data="history.chart" @open="$emit('open', $event)" />
          <p v-if="future" class="income-future" role="status">
            <template v-if="history.future">{{ $t(history.future === 1 ? 'futureOne' : 'futureMany', { count: history.future }) }}</template>
            <template v-else>{{ $t(history.grouping === 'type' ? 'noFutureByCategory' : 'noFutureBySource') }}</template>
          </p>
        </template>
      </div>
    </ChartCard>

    <IncomeSources :grouping="history.grouping" :rows="history.rows" @select="$emit('select', $event)" @reset="$emit('reset')"><slot /></IncomeSources>
  </div>
</template>

<style scoped>
.income-panel { display: grid; align-items: start; gap: var(--panel-gap); grid-template-columns: minmax(0,1.8fr) minmax(21rem,1fr); margin-bottom: var(--panel-gap); }
.income-panel-body { min-width: 0; container-type: inline-size; }
.period-label,.income-context,.income-future { font-size: .82rem; color: var(--wt-text-muted); line-height: 1.4; }
.income-context { display: flex; flex-wrap: wrap; gap: .25rem .75rem; align-items: center; justify-content: space-between; margin-block: .85rem 1rem; }
.income-future { margin-top: .75rem; }
.income-diff { display: inline-flex; align-items: center; gap: .25rem; font-weight: 500; }
.income-diff svg { width: 1rem; height: 1rem; }
.income-diff.up { color: var(--wt-positive); }
.income-diff.down { color: var(--wt-danger); }
.income-disabled { display: grid; justify-items: center; align-content: center; min-height: 12rem; gap: 1rem; color: var(--wt-text-muted); }
.income-panel :deep(.wt-chart-card:not(.wt-chart-fullscreen) .income-chart-plot) { height: clamp(13rem,30vh,23rem); }
.income-panel :deep(.wt-chart-fullscreen .income-panel-body) { display: flex; flex-direction: column; flex: 1; min-height: 0; }
@media (max-width: 640px) {
  .income-panel :deep(.wt-chart-card:not(.wt-chart-fullscreen) .income-chart-plot) { height: clamp(11rem,23vh,15rem); }
}
@media (max-width: 970px) {
  .income-panel { grid-template-columns: minmax(0,1fr); }
}
@container (max-width: 36rem) {
  .income-context { font-size: .765rem; }
}
@container (max-width: 32rem) {
  .income-context { margin-top: 0; }
}
</style>