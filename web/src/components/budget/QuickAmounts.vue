<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, shallowRef } from 'vue'
import { ArrowDownRight, Undo2 } from '@lucide/vue'
import { getBudgetMonth } from '../../api/client'
import type { useBudgetSheet } from '../../composables/useBudgetSheet'
import type { usePlanView } from '../../design/plan'
import type { BudgetMonth, BudgetOccurrence, BudgetSection } from '../../types/budget'
import { budgetMoney, householdDetail, isMonth, shiftMonth } from '../../utils/budget'
import OccurrenceAmount from './OccurrenceAmount.vue'
import { previousAmounts } from '../../utils/budgetPlan'
import { formatMonth } from '../../utils/format'
import PlanIcon from '../../design/PlanIcon.vue'
import SheetAmount from './SheetAmount.vue'

const props = defineProps<{
  data: BudgetMonth
  switching: boolean
  sheet: ReturnType<typeof useBudgetSheet>
  display: ReturnType<typeof usePlanView>
  incomplete: boolean
}>()
const { month } = props.data
const { rows, income, groups, earned, spending, reserved, left, weeklyCounts, monthlyAmount, savedMonthOnly, canCarry,
  saving, amount, values, monthOnly, invalid, changed, setAmount, undoAmount, useOnce } = props.sheet
const { match, showGroup, showSection, pockets, showPockets } = props.display
const prior = shiftMonth(month, -1)
const previous = shallowRef(new Map<string, number>())
const failed = ref(false)
const loading = ref(false)

async function compare() {
  if (!isMonth(prior)) return
  loading.value = true
  failed.value = false
  try {
    const data = await getBudgetMonth(prior)
    if (data.month !== prior) throw new Error(tr('unexpectedMonth'))
    previous.value = previousAmounts(data, rows, props.data.pockets)
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
void compare()

type Entry = { row?: BudgetOccurrence; id: string; label: string; recurring: boolean; weeks?: number }
function visible(tone: BudgetSection, categories: [string, BudgetOccurrence[]][]) {
  if (!showSection(tone, categories)) return []
  return categories.filter(([name, items]) => showGroup(tone, name, items)).map(([name, items]) => ({
    name,
    entries: items.filter(item => match(name) || match(item.label)).map<Entry>(item => ({
      row: item, id: item.id, label: item.label, recurring: canCarry(item), weeks: weeklyCounts.get(item.id),
    })),
  })).filter(group => group.entries.length)
}
const sections = computed(() => [
  { id: 'income', title: tr('income'), icon: 0, total: earned.value, groups: visible('income', income) },
  { id: 'pockets', title: tr('pockets'), icon: 2, total: reserved.value, groups: showPockets.value && pockets.value.length ? [{
    name: tr('monthlyAmounts'), entries: pockets.value.map<Entry>(p => ({ id: p.id, label: p.name, recurring: true })),
  }] : [] },
  { id: 'costs', title: tr('expenses'), icon: 1, total: spending.value, groups: visible('costs', groups) },
].filter(section => section.groups.length))
const hasLinkedIncome = computed(() => sections.value.some(section => section.groups.some(group =>
  group.entries.some(item => item.row?.link?.kind === 'income'),
)))
const previousLabel = isMonth(prior) ? formatMonth(prior, 'short') : tr('previous')
const currentLabel = formatMonth(month, 'short')
function fieldName(item: Entry) {
  return item.label + (item.weeks ? ' ' + tr('perWeek') : '')
}
</script>

<template>
  <div class="quick-amounts">
    <div class="helper">
      <span v-if="failed" role="alert">{{ $t('couldnTLoad') }} {{ previousLabel }}. <button @click="compare">{{ $t('retry') }}</button></span>
      <span v-else-if="loading" role="status">{{ $t('loading') }} {{ previousLabel }}…</span>
      <span v-else-if="hasLinkedIncome">{{ $t('tapAnIncomeAmountToConfirmOrCorrect') }}</span>
      <span v-else-if="previous.size">{{ $t('tapA') }} {{ previousLabel }} {{ $t('amountToReuseItFor') }} {{ currentLabel }} {{ $t('onlyLabelText') }}</span>
      <span v-else>{{ $t('changeAnyAmountBelowRecurringAmountsCarryForward') }}</span>
      <span class="shortcuts">{{ $t('enterMovesToTheNextAmount') }}</span>
    </div>
    <div v-if="sections.length" class="quick-panels" :class="{ split: sections.length > 1 && sections.some(s => s.id === 'costs') }">
      <section v-for="section in sections" :key="section.id" class="wt-card quick-panel" :class="section.id" :aria-label="section.title">
        <h2><PlanIcon :index="section.icon" />{{ section.title }}<strong>{{ incomplete ? '—' : budgetMoney(section.total) }}</strong></h2>
        <div class="quick-groups">
          <div v-for="group in section.groups" :key="group.name" class="quick-group">
            <h3 class="quick-row">
              <strong>{{ group.name }}</strong>
              <span>{{ previousLabel }}</span>
              <span>{{ currentLabel }}</span>
            </h3>
            <div v-for="item in group.entries" :key="item.id" class="quick-row" :class="{ modified: changed(item.id) }"
              :data-pocket="section.id === 'pockets' ? item.id : undefined">
              <div class="item-name">
                {{ item.label }}
                <small v-if="item.row?.link">{{ householdDetail(item.row) }}</small>
                <small v-if="item.weeks">{{ $t('weeklyLabel') }} {{ item.weeks }}<template v-if="!incomplete"> · {{ budgetMoney(monthlyAmount(item.id)) }}</template></small>
                <small v-if="!item.recurring">{{ $t('thisPaymentOnly') }}</small>
                <small v-else-if="savedMonthOnly.has(item.id) && !changed(item.id)">{{ $t('thisMonthOnly') }}</small>
                <button v-if="section.id === 'pockets' && left > 0 && !incomplete" :aria-label="$t('allocateRestTo') + ' ' + item.label"
                  :disabled="saving" @click="useOnce(item.id, amount(item.id) + left)">
                  <ArrowDownRight aria-hidden="true" :size="14" />{{ $t('addRest') }}
                </button>
              </div>
              <span v-if="item.row?.link?.kind === 'income'" class="previous">{{ previous.has(item.id) ? budgetMoney(previous.get(item.id)!) : '—' }}</span>
              <button v-else-if="previous.has(item.id)" class="previous" :disabled="saving || (previous.get(item.id) === amount(item.id) && !invalid.includes(item.id))"
                :aria-label="$t('reuse') + ' ' + previousLabel + ' ' + $t('amountFor') + ' ' + fieldName(item)"
                @click="useOnce(item.id, previous.get(item.id)!)">{{ budgetMoney(previous.get(item.id)!) }}</button>
              <span v-else class="previous" :aria-label="$t('noPreviousAmount')">—</span>
              <OccurrenceAmount v-if="item.row" :row="item.row" :sheet="sheet" :switching="switching" />
              <SheetAmount v-else :label="fieldName(item)" :cents="amount(item.id)" :draft="values[item.id]" :disabled="saving || switching"
                :changed="changed(item.id)" :recurring="item.recurring" :saved-month-only="savedMonthOnly.has(item.id)" v-model:month-only="monthOnly[item.id]"
                :invalid="invalid.includes(item.id)" @change="setAmount(item.id, $event)" />
              <button v-if="changed(item.id)" class="undo" :aria-label="$t('undoAmountFor') + ' ' + item.label" :disabled="saving" @click="undoAmount(item.id)">
                <Undo2 aria-hidden="true" :size="15" /><span>{{ $t('undo') }}</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
    <p v-else-if="!display.noMatches.value" role="status">{{ $t('noAmountsHereYetSwitchToCardsTo') }}</p>
  </div>
</template>

<style scoped>
.quick-amounts { container-type: inline-size; }
.helper {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: .3rem;
  color: var(--wt-text-muted);
  font-size: .83rem;
  margin-bottom: .85rem;
}
.helper button, .quick-row button:not(:disabled) { color: var(--wt-accent); font-weight: 600; }
.helper button:hover, .quick-row button:hover:enabled { color: var(--wt-text); background: var(--wt-hover); }
.quick-panels { display: grid; gap: var(--panel-gap); grid-template-columns: minmax(0, 1fr); align-items: start; }
.quick-panel { container-type: inline-size; min-width: 0; padding: 0; overflow: hidden; }
.income { --tone: var(--chart-in); }
.costs { --tone: var(--chart-out); }
.pockets { --tone: var(--chart-fund); }
h2 {
  display: flex;
  align-items: center;
  gap: .5rem;
  padding: .8rem 1rem;
  background: color-mix(in srgb, var(--tone) 8%, var(--wt-surface));
  font-size: 1rem;
  font-weight: 650;
}
h2 strong { font-weight: 650; margin-left: auto; overflow-wrap: anywhere; }
.quick-groups { column-width: 21rem; column-gap: 1.5rem; padding: 0 .85rem .75rem; }
.quick-group { break-inside: avoid; }
.quick-row {
  display: grid;
  grid-template-columns: minmax(0,1fr) clamp(5.2rem,24%,7.3rem) clamp(6.6rem,30%,8.6rem);
  gap: .28rem;
  align-items: center;
  padding: .25rem 0;
  break-inside: avoid;
  border-top: 1px solid var(--wt-surface-border);
  font-size: .85rem;
  font-variant-numeric: tabular-nums;
}
h3.quick-row { padding-block: .9rem .38rem; border: 0; font-size: .75rem; color: var(--wt-text-muted); }
h3 strong { font-size: .82rem; font-weight: 650; color: var(--wt-text); overflow-wrap: anywhere; }
h3 span, .previous { text-align: right; padding-right: .4rem; }
.previous { width: 100%; color: var(--wt-text-muted); min-height: 2rem; align-content: center; border-radius: .45rem; font-size: .8rem; overflow-wrap: anywhere; }
.item-name { overflow-wrap: anywhere; line-height: 1.35; font-weight: 500; }
.item-name small, .item-name button { display: block; font-size: .75rem; color: var(--wt-text-muted); font-weight: 500; }
.item-name button, .undo { display: flex; gap: .25rem; align-items: center; padding-block: .2rem; border-radius: .35rem; font-size: .78rem; }
.quick-row :deep(.cell), .quick-row :deep(.receipt-cell) { width: 100%; grid-area: 1/3; }
.quick-row :deep(.scope) { grid-area: 2 / 1 / 3 / -1; margin-right: 4.25rem; padding: .15rem 0 .25rem; }
.quick-row :deep(.scope .p-togglebutton) { font-size: .75rem; }
.undo { grid-area: 2/3; justify-self: end; justify-content: center; min-width: 2.5rem; }
@container (min-width: 45rem) {
  .quick-panels:not(.split) > .quick-panel:not(:only-child) { grid-row: 1; }
  .quick-panels:has(:where(.quick-panel + .quick-panel)) { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .quick-panels.split { grid-template-rows: auto 1fr; }
  .split .costs { grid-area: 1 / 2 / 3 / 3; }
}
@container (min-width: 69rem) {
  .quick-panels.split { grid-template-columns: minmax(0,1fr) minmax(0,2fr); }
}
@container (max-width: 45rem) {
  .shortcuts { display: none; }
}
@container (max-width: 21rem) {
  .undo span { display: none; }
  .quick-groups { padding-inline: .5rem; }
  h2 { padding: .7rem; }
  .quick-row { grid-template-columns: minmax(0,1fr) 4.65rem 5.85rem; font-size: .8rem; }
  .quick-row :deep(.scope) { margin-right: 2.6rem; }
  .quick-row :deep(.scope .p-togglebutton) { flex: 1 1 auto; padding-inline: .12rem; }
  h3 span, .previous { padding-right: .22rem; }
}
@media (pointer: coarse) {
  .previous, .undo, .item-name button { min-height: 2.75rem; }
  .quick-row :deep(.cell input) { font-size: 1rem; }
}
</style>
