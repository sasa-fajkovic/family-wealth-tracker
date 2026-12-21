<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref } from 'vue'
import { ChartColumn, ChartNoAxesCombined, ChartPie, ChartScatter, Coins, CalendarDays } from '@lucide/vue'
import type { SummaryResponse } from '../types'
import { todayIndex } from '../utils/plannedChart'
import { categoryComparisons, monthlyBalances } from '../utils/wealthComparisons'
import BalanceComparison from './wealth/BalanceComparison.vue'
import ChangeMap from './wealth/ChangeMap.vue'
import Composition from './wealth/Composition.vue'

const props = defineProps<{
  data: SummaryResponse
  timeline: SummaryResponse
  income: SummaryResponse | null
  previousMonthLabel: string
}>()
const months = computed(() => monthlyBalances(props.timeline, props.income))
const today = computed(() => todayIndex(props.timeline))
const categories = computed(() => categoryComparisons(props.data))
const byPeriod = computed(() => categories.value.filter(row => row.change !== null))
const byMonth = computed(() => categories.value.filter(row => row.magnitude > 0 || (row.monthlyDelta ?? 0) !== 0))
const choices = computed(() => [
  { id: 'composition', label: tr('categories'), icon: ChartPie, show: true },
  { id: 'debt', label: tr('balances'), icon: ChartColumn, show: true },
  { id: 'net', label: tr('netWorthLabel'), icon: ChartNoAxesCombined, show: months.value.some(row => row.debts !== null) },
  { id: 'income', label: tr('income'), icon: Coins, show: months.value.some(row => row.income !== null) },
  { id: 'period', label: tr('periodChange'), icon: ChartScatter, show: byPeriod.value.length > 0 },
  { id: 'month', label: tr('monthlyChange'), icon: CalendarDays, show: byMonth.value.some(row => row.monthlyDelta !== null) },
].filter(choice => choice.show))
const selection = ref('composition')
const active = computed(() => choices.value.some(choice => choice.id === selection.value) ? selection.value : 'composition')
</script>

<template>
  <div data-testid="analytics-explore-grid" class="compare">
    <div class="choices" role="group" :aria-label="$t('compareFinances')">
      <button v-for="choice in choices" :key="choice.id" type="button" :aria-pressed="active === choice.id"
        @click="selection = choice.id">
        <component :is="choice.icon" aria-hidden="true" />{{ choice.label }}
      </button>
    </div>
    <BalanceComparison v-if="active === 'debt'" view="debt" :rows="months" :today="today" />
    <BalanceComparison v-if="active === 'net'" view="net" :rows="months" :today="today" />
    <BalanceComparison v-if="active === 'income'" view="income" :rows="months.slice(0, today + 1)" :today="today" />
    <Composition v-if="active === 'composition'" :rows="categories" />
    <ChangeMap v-if="active === 'period'" :monthly="false" :rows="byPeriod" :previous="previousMonthLabel" />
    <ChangeMap v-if="active === 'month'" monthly :rows="byMonth" :previous="previousMonthLabel" />
  </div>
</template>

<style scoped>
.compare { display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
.choices { display: flex; flex-wrap: wrap; gap: .45rem; }
.choices button {
  display: inline-flex; gap: .52rem; align-items: center; justify-content: center;
  font-size: .85rem; font-weight: 600; min-height: 2.8rem; border-radius: var(--wt-radius);
  padding: .5rem 1rem; color: var(--wt-text); border: 1px solid var(--wt-surface-border); background: var(--wt-surface);
}
.choices svg { width: 1rem; height: 1rem; }
.choices button:hover { color: var(--wt-accent); border-color: var(--wt-accent); }
.choices button[aria-pressed=true] { color: var(--wt-on-action); background: var(--wt-action); }
.choices button[aria-pressed=true]:hover { background: var(--wt-action-hover); }
.compare :deep(.wt-chart-card:not(.wt-chart-fullscreen) .wt-chart-plot) { height: clamp(14rem, 38vh, 23rem); }
@media (max-width: 965px) {
  .choices { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); }
  .choices button { padding: .46rem .25rem; font-size: .81rem; }
}
@media (max-width: 555px) {
  .choices { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .choices button { gap: .28rem; }
}
@media (max-width: 359px) { .choices svg { display: none; } }
</style>
