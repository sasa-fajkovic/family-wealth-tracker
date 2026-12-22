<script setup lang="ts">
import { computed } from 'vue'
import { CircleCheck } from '@lucide/vue'
import { planParts, type PlanPart } from '../../design/plan'
import PlanIcon from '../../design/PlanIcon.vue'
import type { BudgetTotals } from '../../types/budget'
import { budgetMoney, signedMoney } from '../../utils/budget'
import { leftState } from '../../utils/budgetAmounts'

const props = defineProps<{ totals: BudgetTotals }>()
defineEmits<{ select: [part: PlanPart] }>()
const notes = { over: 'tooMuchAllocated', rest: 'stillNeedsAPurpose', done: 'everythingHasAPurpose' }
const state = computed(() => leftState(props.totals))
const moved = computed(() => props.totals.moved_in_cents - props.totals.moved_out_cents)
</script>

<template>
  <div class="plan-tiles">
    <button v-for="part in planParts" :key="part" type="button" class="wt-card plan-tile" @click="$emit('select', part)">
      <span><PlanIcon :part="part" />{{ $t(part) }}</span>
      <strong>{{ budgetMoney(totals[`${part}_cents`]) }}</strong>
    </button>
    <div class="wt-card plan-tile left" :class="state">
      <span><CircleCheck v-if="state === 'done'" class="plan-icon" aria-hidden="true" /><PlanIcon v-else part="left" />{{ $t('leftToAllocate') }}</span>
      <strong data-testid="budget-remaining">{{ budgetMoney(totals.left_cents) }}</strong>
      <small v-if="state !== 'none'">{{ $t(notes[state]) }}</small>
      <small v-if="moved">{{ $t('withOtherMoney', { amount: signedMoney(moved) }) }}</small>
    </div>
  </div>
</template>
