<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, Settings2 } from '@lucide/vue'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Skeleton from 'primevue/skeleton'
import { formatYears, tr } from '../../i18n'
import { formatMonth, formatMonthRange } from '../../utils/format'
import { formatWholeEur } from '../../utils/formatters'
import ChangeGroups from '../ChangeGroups.vue'
import Mix from '../projections/Mix.vue'
import { changesBetween, compact, difference, milestones } from '../projections/model'
import { useForecasts } from '../projections/useForecasts'
import '../projections/forecast.css'
import Change from './Change.vue'
import OwnList from './OwnList.vue'
import Rates from './Rates.vue'
import RateTabs from './RateTabs.vue'
import { firstMonth, forecastTimeline, lineOf, rowsAt } from './timeline'
import WealthHead from './WealthHead.vue'
import WealthPage from './WealthPage.vue'
import { yearSpans } from './wide'
import WideChart from './WideChart.vue'

const props = defineProps<{ idea: number }>()
const route = useRoute()
const router = useRouter()
const { years, scenario, hidden, data, loading, error, retry, options, selected, debts, debtIncluded, toggle, toggleDebt } = useForecasts(() => true)
watch(() => props.idea, () => hidden.value.clear())
const horizons = Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: formatYears(i + 1) }))
const views = [{ id: 'timeline', name: tr('byYear') }, { id: 'mix', name: tr('assetMix') }]
const view = computed({
  get: () => route.query.view === 'mix' ? 'mix' : 'timeline',
  set: id => void router.replace({ query: { ...route.query, view: id } }),
})
const showOptions = ref(false)
const picked = ref<string>()
const forecast = computed(() => data.value && (data.value.forecasts[scenario.value] ?? data.value.forecasts.base))

const stages = computed(() => selected.value ? milestones(selected.value.plan) : [])
const largest = computed(() => Math.max(1, ...stages.value.map(({ value }) => Math.abs(value ?? 0))))
const plan = computed(() => {
  if (props.idea !== 1 || !selected.value || !stages.value.length) return
  const { plan } = selected.value
  const stage = stages.value.find(({ month }) => month === picked.value) ?? stages.value[stages.value.length - 1]
  return {
    label: hidden.value.size ? tr('selectedBalances') : tr('netWorthLabel'), month: stage.month, value: stage.value,
    change: plan.bridge ? difference(stage.value, plan.current) : null, joined: plan.bridge,
    months: [plan.asOf, ...plan.months], values: [plan.current, ...plan.values], today: 0, marked: stage.i + 1,
    changes: changesBetween(plan, -1, stage.i), range: formatMonthRange(plan.asOf, stage.month),
  }
})

const timeline = computed(() => data.value && forecast.value && forecastTimeline(forecast.value, data.value))
const chosen = computed(() => {
  if (props.idea !== 2 || !timeline.value) return
  const { months, today } = timeline.value
  const { values, joined } = lineOf(timeline.value)
  if (values.every(value => value === null)) return
  const start = Math.max(firstMonth(values), today - 24)
  const shown = months.slice(start)
  const spans = yearSpans(shown).filter(({ to }) => to > today - start)
  const span = spans.find(({ year }) => year === picked.value) ?? spans[spans.length - 1]
  const at = span.to + start
  return {
    label: tr('netWorthLabel'), month: months[at], value: values[at], change: joined ? difference(values[at], values[today]) : null, joined,
    months: shown, values: values.slice(start), today: today - start, marked: span.to, tint: [span.from, span.to] as [number, number],
    years: spans.map(({ year }) => year), year: span.year, rows: rowsAt(timeline.value, at, today),
  }
})
const head = computed(() => plan.value ?? chosen.value)
</script>

<template>
  <WealthPage class="forecast-page">
    <div v-if="error" class="wealth-wait fc-card" role="alert">{{ error }} <button class="fc-link" @click="retry++">{{ $t('tryAgain') }}</button></div>
    <div v-else-if="!data || !forecast" class="wealth-wait" role="status" :aria-label="$t('loadingProjections')"><Skeleton height="24rem" border-radius="1rem" /></div>
    <template v-else>
      <WealthHead :label="(head?.label ?? $t('netWorthLabel')) + (head ? ' · ' + formatMonth(head.month) : '')" :amount="formatWholeEur(head?.value ?? null)">
        <i18n-t v-if="head && head.change !== null" keypath="fromTodayIfGrowthStays" scope="global"><template #change><Change :value="head.change" /></template></i18n-t>
        <template #tools>
          <SelectButton v-if="idea === 1" v-model="view" :allow-empty="false" :options="views" option-label="name" option-value="id" :aria-label="$t('projectionViews')" class="whitespace-nowrap wt-touch-select wt-soft-select" />
          <Select v-model="years" :options="horizons" option-label="label" option-value="value" :aria-label="$t('yearsAhead')" />
          <RateTabs v-model="scenario" :alternatives="data.alternatives" />
          <button v-if="idea === 1" class="fc-control wealth-include" :class="{ filtered: hidden.size }" :aria-expanded="showOptions" aria-controls="wealth-inclusion" @click="showOptions = !showOptions">
            <Settings2 /><span>{{ hidden.size ? $t('countOfTotal', { count: options.length - hidden.size, total: options.length }) : $t('allCategories') }}</span><ChevronDown />
          </button>
        </template>
      </WealthHead>
      <section v-show="showOptions && idea === 1" id="wealth-inclusion" class="fc-card fc-options wealth-wait" :aria-label="$t('includedCategories')">
        <button v-for="o in options" :key="o.id" class="fc-control" :aria-pressed="!hidden.has(o.id)" @click="toggle(o.id)"><i class="fc-dot" :style="{ background: o.color }" />{{ o.name }}</button>
        <button v-if="debts.length" class="fc-link" @click="toggleDebt">{{ debtIncluded ? $t('excludeDebts') : $t('includeDebts') }}</button>
        <button v-if="hidden.size" class="fc-link" @click="hidden.clear()">{{ $t('showAll') }}</button>
      </section>
      <WideChart v-if="plan && plan.values.some(value => value !== null)" :label="plan.label + ' ' + $t('byMonth')" :months="plan.months" :values="plan.values" :today="0" :joined="plan.joined" :marked="plan.marked" />
      <WideChart v-else-if="chosen" :label="chosen.label + ' ' + $t('byMonth')" :months="chosen.months" :values="chosen.values" :today="chosen.today" :joined="chosen.joined" :marked="chosen.marked" :tint="chosen.tint" :years="chosen.years" :year="chosen.year" @update:year="picked = $event" />
      <div class="wide-field" :aria-busy="loading">
        <p v-for="issue in data.issues" :key="issue" class="fc-notice">{{ issue }}</p>
        <p v-if="head && !head.joined" class="fc-notice">{{ $t('yourForecastIncludesDifferentAssetsFromYourCurrent') }}</p>
        <p v-if="plan && plan.values.slice(1).every(value => value === null)" class="fc-notice">{{ $t('noFutureValuesForThisSelectionCheckThe') }}</p>
        <div v-if="!head || (selected && !selected.plan.series.length)" class="fc-card">
          <template v-if="hidden.size">{{ $t('chooseAtLeastOneCategory') }} <button class="fc-link" @click="hidden.clear()">{{ $t('showAll') }}</button></template>
          <template v-else>{{ $t('addABalanceToStartExploringYourFuture') }} <RouterLink class="fc-link" to="/monthly-update">{{ $t('updateBalances') }}</RouterLink></template>
        </div>
        <template v-else-if="plan && selected">
          <Mix v-if="view === 'mix'" :path="selected" :title="plan.label" />
          <div v-else class="wealth-stages">
            <section class="fc-card">
              <h2 class="fc-title">{{ $t('yearByYear') }}</h2>
              <div role="group" :aria-label="$t('selectAProjectedYear')">
                <button v-for="stage in stages" :key="stage.month" type="button" :aria-pressed="stage.month === plan.month" @click="picked = stage.month">
                  <span>{{ stage.month.endsWith('-12') ? stage.month.slice(0, 4) : formatMonth(stage.month, 'short') }}</span>
                  <i><b :style="{ width: Math.abs(stage.value ?? 0) / largest * 100 + '%' }" /></i>
                  <strong>{{ compact(stage.value) }}</strong>
                </button>
              </div>
            </section>
            <section class="fc-card wealth-changes">
              <h2 class="fc-title">{{ $t('projectedChanges') }} {{ plan.range }}</h2>
              <ChangeGroups :groups="plan.changes" />
            </section>
          </div>
        </template>
        <OwnList v-else-if="chosen" :title="$t('wouldOwnAndOwe', { year: chosen.year })" :note="$t('changeFromToday')" :rows="chosen.rows" later />
        <Rates :data="forecast" :categories="data.categories" :assets="data.assets" :hidden="hidden" :multiplier="selected?.multiplier ?? 1" />
      </div>
    </template>
  </WealthPage>
</template>

<style scoped>
.wealth-stages { display: grid; grid-template-columns: minmax(17rem, .7fr) minmax(0, 1fr); gap: var(--panel-gap); align-items: start; }
.wealth-stages h2 { margin-bottom: .7rem; }
.wealth-stages button { display: grid; grid-template-columns: 4.2rem 1fr 4.6rem; gap: .75rem; align-items: center; width: calc(100% + 1rem); min-height: 2.75rem; margin-inline: -.5rem; padding-inline: .5rem; border-radius: var(--wt-radius); font-size: .88rem; text-align: left; font-variant-numeric: tabular-nums; }
.wealth-stages button:hover { background: var(--wt-hover); }
.wealth-stages button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); }
.wealth-stages i { height: .42rem; border-radius: 1rem; background: var(--wt-hover); overflow: hidden; }
.wealth-stages i b { display: block; height: 100%; border-radius: inherit; background: var(--chart-main); }
.wealth-stages strong { font-weight: 640; text-align: right; }
.wealth-changes { container-type: inline-size; }
.wealth-include { min-height: 2.75rem; }
.wealth-include.filtered { color: var(--wt-accent); background: var(--wt-selected); border-color: var(--wt-accent); }
.fc-options.wealth-wait { margin-bottom: .75rem; }
@media (max-width: 930px) {
  .wealth-stages { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .wealth-include { width: 2.75rem; padding: 0; }
  .wealth-include span, .wealth-include svg:last-child { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
</style>
