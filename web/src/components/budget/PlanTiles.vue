<script setup lang="ts">
import { computed } from 'vue'
import { CircleCheck } from '@lucide/vue'
import { partLabels, planParts, type PlanPart } from '../../design/plan'
import PlanIcon from '../../design/PlanIcon.vue'
import type { BudgetMonth } from '../../types/budget'
import { budgetMoney, monthName, signedMoney } from '../../utils/budget'
import { leftState, sumCents } from '../../utils/budgetAmounts'

const props = defineProps<{ data: BudgetMonth }>()
defineEmits<{ select: [part: PlanPart] }>()
const notes = { over: 'morePlannedThanIncome', rest: 'stillNeedsAPurpose', done: 'everythingHasAPurpose' }
const totals = computed(() => props.data.totals)
const state = computed(() => leftState(totals.value))
const moved = computed(() => totals.value.moved_in_cents - totals.value.moved_out_cents)
const split = computed(() => {
  const [invested, paid] = (['asset', 'liability'] as const).map(kind => sumCents(props.data.wealth.filter(row => row.kind === kind)))
  return invested && paid ? { invested: budgetMoney(invested), paid: budgetMoney(paid) } : undefined
})
const notCopied = computed(() => props.data.copied_from && totals.value.left_cents && totals.value.left_cents === props.data.uncopied_moves_cents)
</script>

<template>
  <div class="plan-tiles">
    <button v-for="part in planParts" :key="part" type="button" class="wt-card plan-tile" @click="$emit('select', part)">
      <span><PlanIcon :part="part" />{{ $t(partLabels[part]) }}</span>
      <strong>{{ budgetMoney(totals[`${part}_cents`]) }}</strong>
      <small v-if="part === 'wealth' && split">{{ $t('investedAndPaidOff', split) }}</small>
    </button>
    <div class="wt-card plan-tile left" :class="state">
      <span><CircleCheck v-if="state === 'done'" class="plan-icon" aria-hidden="true" /><PlanIcon v-else part="left" />{{ $t('incomeLeft') }}</span>
      <strong data-testid="budget-remaining">{{ budgetMoney(totals.left_cents) }}</strong>
      <small v-if="state !== 'none'">{{ $t(notes[state]) }}</small>
      <small v-if="notCopied">{{ $t('movesNotCopied', { month: monthName(data.copied_from!) }) }}</small>
      <small v-if="moved">{{ $t(moved > 0 ? 'amountMovedIn' : 'amountMovedOut', { amount: signedMoney(moved) }) }}</small>
    </div>
  </div>
</template>
