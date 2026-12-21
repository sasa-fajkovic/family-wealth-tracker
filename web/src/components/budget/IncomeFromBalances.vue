<script setup lang="ts">
import { ChevronDown, Wallet } from '@lucide/vue'
import { computed, ref, shallowRef, watch } from 'vue'
import type { BudgetRule } from '../../types/budget'
import { getBalanceMonth } from '../../api/client'
import { budgetMoney, monthName, ruleInEffect } from '../../utils/budget'
import { chosenIncome, incomeChoices, type IncomeChoice, type IncomeDraft } from '../../utils/budgetIncome'

const props = defineProps<{ month: string; rules: BudgetRule[] }>()
const emit = defineEmits<{ use: [amount: IncomeDraft] }>()
const expanded = ref(false)
const choices = shallowRef<IncomeChoice[]>()
const selected = ref(new Set<string>())
const allLinked = ref(false)
const failed = ref(false)
const retry = ref(0)
const draft = computed(() => chosenIncome(choices.value ?? [], selected.value))

watch([expanded, () => props.month, retry], async ([open, month], _, onCleanup) => {
  choices.value = undefined
  selected.value.clear()
  failed.value = false
  if (!open) return
  let stale = false
  onCleanup(() => { stale = true })
  try {
    const data = await getBalanceMonth(month)
    if (stale) return
    const linked = new Set(props.rules.filter(rule => {
      if (!rule.asset_id || rule.revisions[0].effective_from > month) return false
      const edit = rule.exceptions.find(change => change.month === month)
      if (edit && 'skip' in edit) return false
      return edit?.active || ruleInEffect(rule, month)
    }).map(rule => rule.asset_id))
    const sources = incomeChoices(data)
    choices.value = sources.filter(source => !linked.has(source.id))
    allLinked.value = sources.length > 0 && !choices.value.length
  } catch {
    if (!stale) failed.value = true
  }
})

function useAmount() {
  if (!draft.value) return
  emit('use', draft.value)
  expanded.value = false
}
</script>

<template>
  <div class="income-picker">
    <button class="toggle" type="button" :aria-expanded="expanded" @click="expanded = !expanded">
      <Wallet aria-hidden="true" /> {{ $t('useIncomeFromBalances') }} <ChevronDown aria-hidden="true" />
    </button>
    <div v-if="expanded" class="details">
      <p v-if="failed" role="alert">{{ $t('couldnTLoadIncome') }} <button type="button" @click="retry++">{{ $t('tryAgain') }}</button></p>
      <p v-else-if="!choices" role="status">{{ $t('loadingIncome') }}</p>
      <p v-else-if="allLinked" role="status">{{ $t('allIncomeRecordedThisMonthIsAlreadyLinked') }}</p>
      <p v-else-if="!choices.length" role="status">{{ $t('noIncomeEnteredInBalancesFor') }} {{ monthName(month) }}.</p>
      <template v-else>
        <p>{{ $t('copyAFixedAmountFor') }} {{ monthName(month) }}. Only linked monthly income stays in sync.</p>
        <div class="choices" role="group" :aria-label="$t('incomeIn') + ' ' + monthName(month)">
          <label v-for="row in choices" :key="row.id" :style="{ '--income-color': row.color }">
            <input v-model="selected" type="checkbox" :value="row.id" :disabled="row.cents === null">
            <span>{{ row.name }}<small>{{ row.name.endsWith(' · ' + row.person) ? row.category : row.person + ' · ' + row.category }}</small></span>
            <strong>{{ row.cents === null ? $t('outOfRange') : budgetMoney(row.cents) }}</strong>
          </label>
        </div>
        <div class="apply">
          <span role="status">{{ selected.size ? (draft ? selected.size + ' selected' : $t('chooseAValidNonnegativeTotal')) : $t('selectIncome') }}</span>
          <button type="button" :disabled="!draft" @click="useAmount">{{ draft ? $t('use') + ' ' + budgetMoney(draft.cents) : $t('useAmount') }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.income-picker { border: 1px solid var(--wt-surface-border); border-radius: var(--wt-radius); min-width: 0; }
.toggle { display: flex; align-items: center; gap: .55rem; width: 100%; padding: .6rem .75rem; min-height: 2.75rem; border-radius: inherit; text-align: left; }
.toggle, .details p button { color: var(--wt-accent); font-size: .85rem; font-weight: 600; }
.toggle svg { flex: none; width: 1rem; height: 1rem; }
.toggle svg:last-child { margin-left: auto; }
.toggle[aria-expanded=true] svg:last-child { transform: rotate(180deg); }
.toggle:hover, .choices label:hover, .choices label:has(:checked) { background: var(--wt-selected); }
.details { border-top: 1px solid var(--wt-surface-border); }
.details p, .apply { font-size: .81rem; color: var(--wt-text-muted); margin: 0; padding: .6rem .75rem; }
.choices { overflow-y: auto; max-height: clamp(9rem, 26dvh, 15rem); }
.income-picker .choices label { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: .6rem; padding: .6rem .75rem; align-items: center; cursor: pointer; border-inline-start: .2rem solid var(--income-color); }
.choices input { width: 1rem; height: 1rem; margin: 0; cursor: pointer; }
.choices small { display: block; font-size: .77rem; color: var(--wt-text-muted); font-weight: 500; }
.choices strong { font-weight: 600; font-variant-numeric: tabular-nums; }
.choices span, .choices strong { overflow-wrap: anywhere; }
.apply { display: flex; align-items: center; justify-content: space-between; gap: .4rem; border-top: 1px solid var(--wt-surface-border); }
.apply button { background: var(--wt-action); color: var(--wt-on-action, white); padding: .5rem .75rem; border-radius: var(--wt-radius); font-weight: 600; min-height: 2.5rem; }
.apply button:enabled:hover { background: var(--wt-action-hover); }
.apply button:disabled { background: var(--wt-selected); color: var(--wt-text-muted); }
@media (max-width: 400px) {
  .income-picker .choices label { padding: .55rem .4rem; gap: .35rem; }
  .details p, .apply { padding: .5rem; }
}
</style>
