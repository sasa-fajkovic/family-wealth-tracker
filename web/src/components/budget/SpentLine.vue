<script setup lang="ts">
import { computed } from 'vue'
import type { BudgetMonth } from '../../types/budget'
import { budgetMoney } from '../../utils/budget'

const props = defineProps<{ data: BudgetMonth }>()
const moved = computed(() => props.data.totals.spent_cents - props.data.totals.costs_cents - props.data.totals.from_pockets_cents)
</script>

<template>
  <p v-if="data.filled || moved">
    {{ $t('spentAndKept', { spent: budgetMoney(data.totals.spent_cents), kept: budgetMoney(data.totals.kept_cents) }) }}
    <template v-if="moved">· <RouterLink :to="{ path: '/ledger', query: { month: data.month } }">{{ $t('spentThroughMoves', { amount: budgetMoney(moved) }) }}</RouterLink></template>
  </p>
</template>

<style scoped>
a { text-decoration: underline; text-decoration-color: var(--wt-field-border); text-underline-offset: .2em; }
a:hover { color: var(--wt-accent); text-decoration-color: currentColor; }
</style>
