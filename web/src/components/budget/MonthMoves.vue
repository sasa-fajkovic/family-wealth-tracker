<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight } from '@lucide/vue'
import type { BudgetMonth, LedgerLine } from '../../types/budget'
import { budgetMoney, dayLabel, signedMoney } from '../../utils/budget'
import { endLabel } from '../../utils/budgetMoves'

const props = defineProps<{ data: BudgetMonth }>()
const moves = computed(() => props.data.ledger.filter(({ source }) => source === 'move').sort((a, b) => b.amount_cents - a.amount_cents))
function amount({ from, to, amount_cents }: LedgerLine) {
  if (to.kind === 'available') return signedMoney(amount_cents)
  return from.kind === 'available' ? signedMoney(-amount_cents) : budgetMoney(amount_cents)
}
</script>

<template>
  <section v-if="moves.length" class="wt-card plan-section moves" aria-labelledby="moves-title">
    <header>
      <h2 id="moves-title">{{ $t('movesThisMonth') }}</h2>
      <RouterLink :to="{ path: '/ledger', query: { month: data.month, show: 'moves' } }">{{ $t('openLedger') }}<ArrowRight aria-hidden="true" /></RouterLink>
    </header>
    <ul class="month-moves">
      <li v-for="move in moves" :key="move.id">
        <span>{{ endLabel(move.from) }} <ArrowRight :aria-label="$t('movedTo')" /> {{ endLabel(move.to) }}<small class="note-text">{{ [move.date && dayLabel(move.date), move.note].filter(Boolean).join(' · ') }}</small></span>
        <b>{{ amount(move) }}</b>
      </li>
    </ul>
  </section>
</template>
