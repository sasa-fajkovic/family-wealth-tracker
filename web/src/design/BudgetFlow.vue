<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { ChevronDown } from '@lucide/vue'
import { usePhoneLayout } from '../composables/usePhoneLayout'
import { tr } from '../i18n'
import type { BudgetMonth } from '../types/budget'
import Distribution from './family/Distribution.vue'
import type { Flow } from './flow'
import type { PlanPart } from './plan'
import { distinctColors } from './planColors'

const props = defineProps<{ data: BudgetMonth; pocketColor: (row: BudgetMonth['pockets'][number]) => string }>()
defineEmits<{ select: [part: PlanPart] }>()
const storage = 'wealthtrack-budget-flow'
const uid = 'allocations-' + useId()
const phone = usePhoneLayout()
const choice = ref(localStorage.getItem(storage))
const expanded = computed(() => choice.value ? choice.value === 'open' : !phone.value)
function toggle() {
  choice.value = expanded.value ? 'closed' : 'open'
  localStorage.setItem(storage, choice.value)
}

const left = computed(() => props.data.totals.left_cents)
const incomeColor = computed(() => distinctColors(props.data.income.map(row => row.name), 'income'))
const present = (rows: Flow[]) => rows.filter(row => row.value > 0)
const sources = computed(() => present([
  ...props.data.income.map(row => ({
    id: 'income-' + row.asset_id, label: row.name, value: row.amount_cents, color: incomeColor.value(row.name), target: 'income' as const,
  })),
  { id: 'moved-in', label: tr('otherMoney'), value: props.data.totals.moved_in_cents, color: 'var(--chart-gold)' },
  { id: 'gap', label: tr('shortfall'), value: -left.value, color: 'var(--wt-danger)' },
]))
const destinations = computed(() => present([
  { id: 'costs', label: tr('costs'), value: props.data.totals.costs_cents, color: 'var(--chart-out)', target: 'costs' as const },
  ...props.data.pockets.map(row => ({
    id: 'pocket-' + row.id, label: row.name, value: row.amount_cents, color: props.pocketColor(row), target: 'pockets' as const,
  })),
  ...props.data.wealth.map(row => ({
    id: 'wealth-' + row.asset_id, label: row.name, value: row.amount_cents, color: row.color, target: 'wealth' as const,
  })),
  { id: 'moved-out', label: tr('otherMoney'), value: props.data.totals.moved_out_cents, color: 'var(--chart-gold)' },
  { id: 'left', label: tr('leftToAllocate'), value: left.value, color: 'var(--chart-rest)' },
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
