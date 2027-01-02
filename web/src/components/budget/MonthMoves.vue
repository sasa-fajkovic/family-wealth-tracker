<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, ChevronRight } from '@lucide/vue'
import { linePage } from '../../design/plan'
import type { BudgetMonth, LedgerLine } from '../../types/budget'
import { budgetMoney, dayLabel, signedMoney } from '../../utils/budget'
import { sumCents } from '../../utils/budgetAmounts'
import { endLabel, monthMoves } from '../../utils/budgetMoves'
import { formatMonth } from '../../utils/format'
import FullCard from '../ui/FullCard.vue'
import FullTitle from '../ui/FullTitle.vue'
import HelpMark from '../ui/HelpMark.vue'

const props = defineProps<{ data: BudgetMonth }>()
const payers = computed(() => props.data.pockets.filter(({ pays_bills }) => pays_bills))
const all = computed(() => monthMoves(props.data))
const costsOf = (id?: string) => all.value.filter(({ from, to }) => to.kind === 'cost' && from.kind === 'pocket' && from.id === id)
const paid = computed(() => payers.value.map(({ id, name }) => ({ id, name, lines: costsOf(id) })).filter(({ lines }) => lines.length))
const moves = computed(() => all.value.filter(line => !paid.value.some(({ lines }) => lines.includes(line))))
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
        <HelpMark :text="$t('helpMoves')" :about="$t('movesThisMonth')" />
        <RouterLink :to="{ path: '/ledger', query: { month: data.month, show: 'moves' } }">{{ $t('openLedger') }}<ArrowRight aria-hidden="true" /></RouterLink>
      </header>
      <ul v-if="all.length" class="month-moves">
        <li v-for="{ id, name, lines } in paid" :key="id">
          <details>
            <summary><ChevronRight aria-hidden="true" /><span>{{ name }} <ArrowRight :aria-label="$t('movedTo')" /> {{ $t('movedCosts', { count: lines.length }) }}</span><b>{{ budgetMoney(sumCents(lines)) }}</b></summary>
            <ul>
              <li v-for="move in lines" :key="move.id">
                <span><RouterLink :to="linePage({ kind: 'cost', id: move.to.id! }, data.month)">{{ endLabel(move.to) }}</RouterLink><small>{{ move.date && dayLabel(move.date) }}</small></span>
                <b>{{ amount(move) }}</b>
              </li>
            </ul>
          </details>
        </li>
        <li v-for="move in moves" :key="move.id">
          <span>{{ endLabel(move.from) }} <ArrowRight :aria-label="$t('movedTo')" /> <RouterLink v-if="move.to.kind === 'cost'" :to="linePage({ kind: 'cost', id: move.to.id! }, data.month)">{{ endLabel(move.to) }}</RouterLink><template v-else>{{ endLabel(move.to) }}</template><small class="note-text">{{ [move.date && dayLabel(move.date), move.note].filter(Boolean).join(' · ') }}</small></span>
          <b>{{ amount(move) }}</b>
        </li>
      </ul>
      <p v-else>{{ $t('noMovesYet') }}</p>
    </section>
  </FullCard>
</template>
