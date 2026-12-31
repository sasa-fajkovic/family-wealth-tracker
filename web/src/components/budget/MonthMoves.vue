<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { linePage } from '../../design/plan'
import type { BudgetMonth, LedgerLine } from '../../types/budget'
import { budgetMoney, dayLabel, signedMoney } from '../../utils/budget'
import { endLabel, monthMoves } from '../../utils/budgetMoves'
import { formatMonth } from '../../utils/format'
import FullCard from '../ui/FullCard.vue'
import FullTitle from '../ui/FullTitle.vue'

const props = defineProps<{ data: BudgetMonth }>()
const moves = computed(() => monthMoves(props.data))
function amount({ from, to, amount_cents }: LedgerLine) {
  if (to.kind === 'available') return signedMoney(amount_cents)
  return from.kind === 'available' ? signedMoney(-amount_cents) : budgetMoney(amount_cents)
}
</script>

<template>
  <FullCard v-slot="{ to, shown }" name="moves" :page="$t('plan')" :note="formatMonth(data.month)">
    <section class="wt-card plan-section moves" aria-labelledby="moves-title">
      <header>
        <FullTitle id="moves-title" :title="$t('movesThisMonth')" :to="to" :note="shown" />
        <RouterLink :to="{ path: '/ledger', query: { month: data.month, show: 'moves' } }">{{ $t('openLedger') }}<ArrowRight aria-hidden="true" /></RouterLink>
      </header>
      <ul v-if="moves.length" class="month-moves">
        <li v-for="move in moves" :key="move.id">
          <span>{{ endLabel(move.from) }} <ArrowRight :aria-label="$t('movedTo')" /> <RouterLink v-if="move.to.kind === 'cost'" :to="linePage({ kind: 'cost', id: move.to.id! }, data.month)">{{ endLabel(move.to) }}</RouterLink><template v-else>{{ endLabel(move.to) }}</template><small class="note-text">{{ [move.date && dayLabel(move.date), move.note].filter(Boolean).join(' · ') }}</small></span>
          <b>{{ amount(move) }}</b>
        </li>
      </ul>
      <p v-else>{{ $t('noMovesYet') }}</p>
    </section>
  </FullCard>
</template>
