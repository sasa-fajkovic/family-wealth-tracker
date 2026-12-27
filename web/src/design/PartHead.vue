<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { getBudgetState } from '../api/client'
import { budgetVersion } from '../composables/useBudgetMonth'
import { getIncome } from '../composables/useMoney'
import { tr } from '../i18n'
import { formatMonth } from '../utils/format'
import MonthTrend from './MonthTrend.vue'
import { incomeByMonth, plannedByMonth, type Amounts } from './partTrend'
import { partLabels, type PlanPart } from './plan'

const props = defineProps<{ part: PlanPart; month: string; cents: number }>()
defineEmits<{ select: [month: string] }>()
const recorded = shallowRef<Amounts>()
const error = ref('')

watch([() => props.part, () => props.month, budgetVersion], async ([part], _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  try {
    if (part === 'income') await getIncome().show(summary => { if (current) recorded.value = incomeByMonth(summary) })
    else await getBudgetState().show(({ budget }) => { if (current) recorded.value = plannedByMonth(budget.months, part) })
    if (current) error.value = ''
  } catch (cause) {
    if (current) error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}, { immediate: true })
</script>

<template>
  <MonthTrend class="part-top" :label="$t(partLabels[part]) + ' · ' + formatMonth(month)" :name="$t(partLabels[part])" :month="month" :cents="cents" :recorded="recorded" :error="error" :costs="part === 'costs'" averaged @select="$emit('select', $event)">
    <RouterLink class="part-back" :to="{ path: '/budget', query: { month, focus: part } }"><ArrowLeft aria-hidden="true" />{{ $t('plan') }}</RouterLink>
  </MonthTrend>
</template>

<style scoped>
.part-top { animation: part-in .22s cubic-bezier(.2, .8, .3, 1) backwards; }
.part-back { display: flex; align-items: center; gap: .4rem; width: fit-content; min-height: 2.2rem; font-size: .86rem; font-weight: 600; color: var(--wt-accent); }
.part-back:hover { text-decoration: underline; }
@keyframes part-in { from { opacity: .2; transform: translateY(.6rem); } }
@media (prefers-reduced-motion: reduce) { .part-top { animation: none; } }
</style>
