<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight } from '@lucide/vue'
import type { BudgetMonth } from '../../types/budget'
import { dayLabel, signedMoney } from '../../utils/budget'
import { endLabel } from '../../utils/budgetMoves'

const props = defineProps<{ data: BudgetMonth }>()
const moves = computed(() => props.data.ledger.filter(({ source, from, to }) => source === 'move' && (to.kind === 'spent' || [from.kind, to.kind].includes('available'))))
</script>

<template>
  <section v-if="moves.length" class="wt-card plan-section" aria-labelledby="other-money-title">
    <header>
      <h2 id="other-money-title">{{ $t('otherMoney') }}</h2>
      <RouterLink :to="{ path: '/ledger', query: { month: data.month } }">{{ $t('openLedger') }}</RouterLink>
    </header>
    <ul class="other-money">
      <li v-for="move in moves" :key="move.id">
        <span>{{ endLabel(move.from) }} <ArrowRight :aria-label="$t('movedTo')" /> {{ endLabel(move.to) }}<small>{{ [move.date && dayLabel(move.date), move.note].filter(Boolean).join(' · ') }}</small></span>
        <b>{{ signedMoney(move.to.kind === 'available' ? move.amount_cents : -move.amount_cents) }}</b>
      </li>
    </ul>
  </section>
</template>
