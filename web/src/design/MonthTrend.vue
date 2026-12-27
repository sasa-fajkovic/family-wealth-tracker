<script setup lang="ts">
import { computed } from 'vue'
import { spans, useSharedFilters } from '../composables/useSharedFilters'
import { budgetMoney, shiftMonth } from '../utils/budget'
import { formatWholeEur } from '../utils/formatters'
import { partTrend, type Amounts } from './partTrend'
import Change from './wealth/Change.vue'
import ChartTop from './wealth/ChartTop.vue'
import RangeTabs from './wealth/RangeTabs.vue'
import WealthFigure from './wealth/WealthFigure.vue'
import WideChart from './wealth/WideChart.vue'

const props = defineProps<{ label: string; name: string; month: string; cents: number; recorded?: Amounts; error?: string; costs?: boolean; averaged?: boolean }>()
defineEmits<{ select: [month: string] }>()
const { range } = useSharedFilters()

const amounts = computed(() => {
  if (!props.recorded) return
  const { month, cents, recorded } = props
  return recorded.has(month) ? new Map(recorded).set(month, cents) : recorded
})
const trend = computed(() => amounts.value && partTrend(amounts.value, props.month, spans[range.value]))
const chart = computed(() => {
  if (!trend.value) return
  const { months, values, today, marked } = trend.value
  return { months, values, today, marked }
})
const average = computed(() => props.averaged ? trend.value?.average ?? undefined : undefined)
const change = computed(() => {
  const before = amounts.value?.get(shiftMonth(props.month, -1))
  return before === undefined || !amounts.value?.has(props.month) ? undefined : (props.cents - before) / 100
})
</script>

<template>
  <ChartTop class="month-trend" :charted="!recorded || !!chart">
    <template #figures>
      <slot />
      <WealthFigure :label="label" :amount="budgetMoney(cents)">
        <template v-if="change !== undefined"><Change :value="change" :debt="costs" /> {{ $t('vsLastMonth') }}</template>
        <template v-if="average !== undefined"><template v-if="change !== undefined"> · </template>{{ $t('monthlyAverage') }} <b>{{ formatWholeEur(average) }}</b></template>
      </WealthFigure>
    </template>
    <template #tools><RangeTabs v-model="range" :spans="spans" /></template>
    <template #default="{ covers }">
      <p v-if="error" role="alert" class="trend-error">{{ error }}</p>
      <WideChart v-if="chart" :label="name" v-bind="chart" :tone="costs ? 'out' : 'main'" :covers="covers" joined bridged from-zero @open="$emit('select', $event)" />
      <div v-else-if="!recorded && !error" class="trend-wait" />
    </template>
  </ChartTop>
</template>

<style scoped>
.trend-wait { height: var(--chart-height); }
.month-trend :deep(.wealth-line b) { color: var(--wt-text); font-weight: 640; font-variant-numeric: tabular-nums; }
.month-trend :deep(.wealth-line .up) { color: var(--wt-positive); }
.month-trend :deep(.wealth-line .down) { color: var(--wt-danger); }
.trend-error { margin: 0 var(--page-inset) .6rem; color: var(--wt-danger); }
</style>
