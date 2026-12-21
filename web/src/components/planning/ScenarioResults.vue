<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { formatEur, formatMonth } from '../../utils/format'
import type { Balances, PlanState, Simulation } from '../../types/planning'
import ChoiceField from '../ui/ChoiceField.vue'
import ScenarioChart from './ScenarioChart.vue'

const props = defineProps<{ result: Simulation; people: PlanState['persons']; stale: boolean }>()
const names = computed(() => new Map(props.people.map(p => [p.id, p.name])))
const ownerName = (id: string | null) => id ? (names.value.get(id) ?? tr('unknownOwner')) : tr('householdPool')
const index = ref(props.result.months.length)
const selected = computed(() => props.result.months[index.value - 1])
const current = computed(() => selected.value ?? props.result.opening)
const month = computed(() => selected.value?.month ?? props.result.as_of)
const fmt = (c: number) => formatEur(c / 100)
const short = (m: string) => formatMonth(m, 'short')
const options = computed(() => [
  { value: 0, label: short(props.result.as_of) },
  ...props.result.months.map((m, i) => ({ value: i + 1, label: short(m.month) })),
])
const rows: [keyof Balances, string][] = [
  ['cash_cents', tr('cashLabel')], ['investments_cents', tr('newInvestments')],
  ['recorded_assets_cents', tr('otherExistingAssets')], ['recorded_debt_cents', tr('existingDebts')],
  ['property_cents', tr('newProperty')], ['deposit_cents', tr('purchaseDeposit')], ['loan_cents', tr('newLoan')],
]
const visible = computed(() => rows.filter(([key]) => key === 'cash_cents' || current.value[key] !== 0))
watch(() => props.result, (next, old) => {
  const prior = old.months[index.value - 1]
  if (!prior || index.value === old.months.length) {
    index.value = prior ? next.months.length : 0
    return
  }
  const i = next.months.findIndex(row => row.month === prior.month)
  index.value = i >= 0 ? i + 1 : next.months.length
})
</script>

<template>
  <section class="results" :aria-label="$t('scenarioResults')">
    <p v-if="stale" class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{{ $t('showingTheLastPreviewPreviewYourChangesTo') }}</p>
    <ScenarioChart :result="result" :index="index" @select="index = $event" />
    <div class="wt-card breakdown">
      <header>
        <h3>{{ selected ? $t('monthInDetail') : $t('openingBalances') }}</h3>
        <div class="stepper">
          <button type="button" :aria-label="$t('previousScenarioMonth')" :disabled="!index" @click="index--"><ChevronLeft /></button>
          <ChoiceField class="plan-field" :label="$t('scenarioMonth')" v-model="index" :options="options" />
          <button type="button" :aria-label="$t('nextScenarioMonth')" :disabled="index === result.months.length" @click="index++"><ChevronRight /></button>
        </div>
      </header>
      <dl>
        <div v-for="[key,label] in visible" :key="key"><dt>{{ label }}</dt><dd>{{ fmt(current[key]) }}</dd></div>
        <div class="total"><dt>{{ $t('netWorthLabel') }}</dt><dd>{{ fmt(current.net_worth_cents) }}</dd></div>
      </dl>
      <p v-if="current.funding_gap_cents > 0" class="gap">{{ $t('cashShortfallOf') }} {{ fmt(current.funding_gap_cents) }} {{ $t('acrossIndividualAccountsAndTheHouseholdPoolEach') }}</p>
      <template v-if="selected">
        <p v-if="selected.unallocated_cents">{{ $t('through') }} {{ short(month) }}, {{ fmt(selected.unallocated_cents) }} {{ $t('ofTheSurplusIsUnassignedAndStaysOutside') }}</p>
        <details :key="month" :open="selected.events.length > 0 && selected.events.length <= 5">
          <summary>{{ $t('expectedMovements') }} {{ short(month) }} ({{ selected.events.length }})</summary>
          <ul><li v-for="(e,i) in selected.events" :key="i"><span>{{ e.kind ? $t(e.kind) : e.label }} · {{ ownerName(e.owner_id) }}</span><strong>{{ fmt(e.amount_cents) }}</strong></li></ul>
          <p v-if="!selected.events.length">{{ $t('noScheduledCashMovements') }}</p>
        </details>
      </template>
    </div>
    <details class="wt-card breakdown">
      <summary>{{ $t('openingBalancesAndCalculation') }}</summary>
      <p>{{ $t('eachAccountStartsFromTheLastRecordedBalance') }} {{ short(result.as_of) }}. {{ result.missing_opening }} {{ $t('missingBalancesContributeNoOpeningValueThisScenario') }} {{ result.ignored_future_points }} {{ $t('laterEntries') }}</p>
      <ul><li v-for="r in result.recorded" :key="r.id">
        <span>{{ r.label }} · {{ ownerName(r.owner_id) }} · {{ r.observation_month ? short(r.observation_month) : $t('missingObservation') }}</span>
        <strong>{{ r.amount_cents === null ? '—' : fmt(r.amount_cents) }}</strong>
      </li></ul>
      <p>{{ $t('existingAssetsIncludedInProjectionsGrowAtTheir') }}</p>
      <p>{{ $t('growthAppliesToTheOpeningMonthlyBalanceMonthly') }}</p>
    </details>
  </section>
</template>

<style scoped>
.results { display: grid; min-width: 0; grid-template-columns: minmax(0,1fr); gap: 1rem; font-variant-numeric: tabular-nums; align-content: start; }
.breakdown { padding: 1rem; min-width: 0; }
header, dl div, li { display: flex; justify-content: space-between; gap: .45rem; align-items: center; flex-wrap: wrap; }
header { margin-bottom: .8rem; }
h3, .total { font-weight: 600; }
.stepper { display: flex; align-items: end; gap: .3rem; max-width: 100%; }
.stepper button { width: 2rem; height: 2.6rem; color: var(--wt-action); border-radius: .5rem; display: grid; place-items: center; }
.stepper button:disabled { color: var(--wt-text-muted); opacity: .44; }
.stepper button:enabled:hover { background: color-mix(in srgb, var(--wt-action) 10%, transparent); }
.stepper svg { width: 1.15rem; }
dl div, li { padding: .5rem 0; border-top: 1px solid var(--wt-surface-border); font-size: .88rem; overflow-wrap: anywhere; }
li span { flex: 1 1 9rem; }
li strong { font-weight: 500; }
dl .total { font-size: 1rem; }
p { margin-top: .5rem; color: var(--wt-text-muted); font-size: .82rem; line-height: 1.55; }
.gap { color: var(--wt-danger, #c2413b); }
.breakdown details { margin-top: .9rem; }
ul { margin-top: .7rem; }
</style>
