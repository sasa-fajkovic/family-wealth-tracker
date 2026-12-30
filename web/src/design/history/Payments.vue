<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { getBudgetState } from '../../api/client'
import ActionLink from '../../components/ui/ActionLink.vue'
import { budgetVersion } from '../../composables/useBudgetMonth'
import type { Asset } from '../../types'
import type { Budget } from '../../types/budget'
import { budgetMoney } from '../../utils/budget'
import { formatDate, formatMonth } from '../../utils/format'
import { itemPayments } from './history'

const props = defineProps<{ id: string; items: Asset[] }>()
const few = 8
const budget = shallowRef<Budget>()
const whole = ref(false)
watch(budgetVersion, async (_, __, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  await getBudgetState().show(answer => { if (current) budget.value = answer.budget }).catch(() => undefined)
}, { immediate: true })
const payments = computed(() => budget.value ? itemPayments(budget.value, props.id, props.items) : [])
const long = computed(() => payments.value.length > few + 2)
const shown = computed(() => long.value && !whole.value ? payments.value.slice(0, few) : payments.value)
</script>

<template>
  <section v-if="payments.length" class="wt-card payments" aria-labelledby="payments-title">
    <h2 id="payments-title">{{ $t('payments') }}</h2>
    <ul>
      <li v-for="row in shown" :key="row.item + row.month">
        <ActionLink :to="{ path: '/budget', query: { month: row.month, item: row.item } }">
          <span><b>{{ row.date ? formatDate(row.date) : formatMonth(row.month, 'short') }}</b><small>{{ row.source }}</small><small v-if="row.note" class="note-text">{{ row.note }}</small></span>
          <strong>{{ budgetMoney(row.cents) }}</strong>
        </ActionLink>
      </li>
    </ul>
    <button v-if="long" type="button" :aria-expanded="whole" @click="whole = !whole">{{ whole ? $t('showFewer') : $t('showAllCount', { count: payments.length }) }}</button>
  </section>
</template>

<style scoped>
.payments { padding: var(--panel-pad); min-width: 0; font-size: .92rem; font-variant-numeric: tabular-nums; }
h2 { margin-bottom: .3rem; }
ul { margin: 0; padding: 0; list-style: none; }
li + li { border-top: 1px solid var(--wt-surface-border); }
a { display: flex; align-items: center; justify-content: space-between; gap: .75rem; margin-inline: -.5rem; padding: .5rem; border-radius: var(--wt-radius); color: var(--wt-text); }
a:hover { background: var(--wt-hover); }
span { min-width: 0; overflow-wrap: anywhere; }
b { font-weight: 600; }
strong { font-weight: 600; white-space: nowrap; }
small { display: block; color: var(--wt-text-muted); font-size: .8rem; line-height: 1.35; }
button { min-height: 2.75rem; margin-bottom: -.6rem; color: var(--wt-accent); font-size: .84rem; font-weight: 600; }
button:hover { text-decoration: underline; }
</style>
