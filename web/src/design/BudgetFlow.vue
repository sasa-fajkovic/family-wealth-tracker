<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { ChevronDown } from '@lucide/vue'
import { tr } from '../i18n'
import type { BudgetMonth } from '../types/budget'
import { lineKey, type LineKind } from '../utils/budgetAmounts'
import Distribution from './family/Distribution.vue'
import type { Flow } from './flow'
import { linePage, type PlanPart } from './plan'
import { distinctColors } from './planColors'

const props = defineProps<{ data: BudgetMonth; pocketColor: (row: BudgetMonth['pockets'][number]) => string }>()
defineEmits<{ select: [part: PlanPart] }>()
const storage = 'wealthtrack-budget-flow'
const uid = 'allocations-' + useId()
const expanded = ref(localStorage.getItem(storage) === 'open')
function toggle() {
  expanded.value = !expanded.value
  localStorage.setItem(storage, expanded.value ? 'open' : 'closed')
}

const left = computed(() => props.data.totals.left_cents)
const incomeColor = computed(() => distinctColors(props.data.income.map(row => row.name), 'income'))
const present = (rows: Flow[]) => rows.filter(row => row.value > 0)
const item = (kind: LineKind, id: string) => ({ id: lineKey(kind, id), to: linePage({ kind, id }, props.data.month, 'flow') })
const sources = computed(() => present([
  ...props.data.income.map(row => ({
    ...item('income', row.asset_id), label: row.name, value: row.amount_cents, color: incomeColor.value(row.name),
  })),
  { id: 'moved-in', label: tr('movedIn'), value: props.data.totals.moved_in_cents, color: 'var(--chart-gold)' },
  { id: 'gap', label: tr('shortfall'), value: -left.value, color: 'var(--wt-danger)' },
]))
const destinations = computed(() => present([
  { id: 'costs', label: tr('costs'), value: props.data.totals.costs_cents, color: 'var(--chart-out)', target: 'costs' as const },
  ...props.data.pockets.map(row => ({
    ...item('pocket', row.id), label: row.name, value: row.amount_cents, color: props.pocketColor(row),
  })),
  ...props.data.wealth.map(row => ({
    ...item('wealth', row.asset_id), label: row.name, value: row.amount_cents, color: row.color,
  })),
  { id: 'moved-out', label: tr('movedOut'), value: props.data.totals.moved_out_cents, color: 'var(--chart-gold)' },
  { id: 'left', label: tr('incomeLeft'), value: left.value, color: 'var(--chart-rest)' },
]))
</script>

<template>
  <section v-if="sources.length || destinations.length" class="wt-card budget-flow" :aria-label="$t('whereItGoes')">
    <button type="button" class="flow-toggle" :aria-expanded="expanded" :aria-controls="uid" @click="toggle">
      <ChevronDown aria-hidden="true" />{{ $t('whereItGoes') }}
    </button>
    <Distribution v-if="expanded" :id="uid" :sources="sources" :destinations="destinations" :left="left" @select="$emit('select', $event)" />
  </section>
</template>

<style scoped>
.budget-flow { padding: .55rem var(--panel-pad); container-type: inline-size; }
.flow-toggle { display: flex; align-items: center; gap: .4rem; min-height: 2.1rem; font-size: 1.03rem; font-weight: 650; border-radius: .6rem; }
.flow-toggle svg { width: 1rem; height: 1rem; }
.flow-toggle[aria-expanded=false] svg { transform: rotate(-90deg); }
.flow-toggle:hover { color: var(--wt-accent); }
@media (pointer: coarse) {
  .flow-toggle { min-height: 2.75rem; }
}
</style>
