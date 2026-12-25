<script setup lang="ts">
import { computed, ref } from 'vue'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import { ArrowRight } from '@lucide/vue'
import { formatYears } from '../../i18n'
import { formatMonth } from '../../utils/format'
import { formatWholeEur } from '../../utils/formatters'
import { useMonthLink } from '../../composables/chosenMonth'
import Assumptions from '../projections/Assumptions.vue'
import { difference, scenarios } from '../projections/model'
import { useForecasts } from '../../composables/useForecasts'
import '../projections/forecast.css'
import Change from './Change.vue'
import OwnList from './OwnList.vue'
import RateTabs from './RateTabs.vue'
import { firstMonth, forecastTimeline, lineOf, rowsAt } from './timeline'
import WealthHead from './WealthHead.vue'
import WealthPage from './WealthPage.vue'
import { yearSpans } from './wide'
import WideChart from './WideChart.vue'

const monthLink = useMonthLink()
const { years, scenario, answer, forecast, issues, loading, error, retry } = useForecasts()
const horizons = Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: formatYears(i + 1) }))
const picked = ref<string>()
const multiplier = computed(() => scenarios.find(({ id }) => id === scenario.value)!.multiplier)
const timeline = computed(() => answer.value && forecast.value && forecastTimeline(forecast.value, answer.value))
const shown = computed(() => {
  if (!timeline.value) return
  const { months, today } = timeline.value
  const { values, joined } = lineOf(timeline.value)
  if (values.every(value => value === null)) return
  const start = Math.max(firstMonth(values), today - 24)
  const kept = months.slice(start)
  const spans = yearSpans(kept).filter(({ to }) => to > today - start)
  const span = spans.find(({ year }) => year === picked.value) ?? spans[spans.length - 1]
  const at = span.to + start
  return {
    month: months[at], value: values[at], change: joined ? difference(values[at], values[today]) : null, joined,
    months: kept, values: values.slice(start), today: today - start, marked: span.to, tint: [span.from, span.to] as [number, number],
    years: spans.map(({ year }) => year), year: span.year, rows: rowsAt({ ...timeline.value, holdings: timeline.value.holdings.filter(({ values }) => values[at] !== null) }, at, today),
  }
})
</script>

<template>
  <WealthPage>
    <div v-if="error" class="wealth-wait fc-card" role="alert">{{ error }} <button class="fc-link" @click="retry++">{{ $t('tryAgain') }}</button></div>
    <div v-else-if="!answer || !forecast" class="wealth-wait" role="status" :aria-label="$t('loadingProjections')"><Skeleton height="24rem" border-radius="1rem" /></div>
    <template v-else>
      <WealthHead :label="$t('netWorthLabel') + (shown ? ' · ' + formatMonth(shown.month) : '')" :amount="formatWholeEur(shown?.value ?? null)">
        <i18n-t v-if="shown && shown.change !== null" keypath="fromTodayIfGrowthStays" scope="global"><template #change><Change :value="shown.change" /></template></i18n-t>
        <template #tools>
          <Select v-model="years" class="years" :options="horizons" option-label="label" option-value="value" :aria-label="$t('yearsAhead')" />
          <RateTabs v-model="scenario" :alternatives="answer.alternatives" />
          <RouterLink class="what-if-link" :to="monthLink({ path: '/projections', query: { view: 'planning' } })">{{ $t('whatIf') }}<ArrowRight aria-hidden="true" /></RouterLink>
        </template>
      </WealthHead>
      <WideChart v-if="shown" :label="$t('netWorthLabel') + ' ' + $t('byMonth')" :months="shown.months" :values="shown.values" :today="shown.today" :joined="shown.joined" :marked="shown.marked" :tint="shown.tint" :years="shown.years" :year="shown.year" @update:year="picked = $event" />
      <div class="wide-field" :aria-busy="loading">
        <p v-for="issue in issues" :key="issue" class="fc-notice">{{ issue }}</p>
        <p v-if="shown && !shown.joined" class="fc-notice">{{ $t('yourForecastIncludesDifferentAssetsFromYourCurrent') }}</p>
        <OwnList v-if="shown?.rows.length" :title="$t('wouldOwnAndOwe', { year: shown.year })" :note="$t('changeFromToday')" :rows="shown.rows" later />
        <p v-else class="wt-card wealth-none">{{ $t('addABalanceToStartExploringYourFuture') }} <RouterLink class="fc-link" :to="monthLink('/monthly-update')">{{ $t('updateBalances') }}</RouterLink></p>
        <Assumptions :data="forecast" :categories="answer.categories" :assets="answer.assets" :multiplier="multiplier" />
        <RouterLink class="wt-link-button wt-link-button-secondary wealth-rates" :to="monthLink('/admin?view=categories')">{{ $t('manageRates') }}</RouterLink>
      </div>
    </template>
  </WealthPage>
</template>

<style scoped>
.wealth-rates { justify-self: start; }
.what-if-link { display: inline-flex; align-items: center; gap: .4rem; min-height: 2.75rem; padding: .5rem .8rem; border: 1px solid var(--wt-surface-border); border-radius: var(--wt-radius); background: var(--wt-surface); font-size: .865rem; font-weight: 600; white-space: nowrap; }
.what-if-link:hover { border-color: var(--wt-field-border); }
@media (max-width: 640px) {
  .wealth-page .wealth-tools > .years { flex-basis: 5.5rem; }
  .what-if-link { padding-inline: .65rem; font-size: .82rem; }
}
@media (max-width: 389px) {
  .what-if-link svg { display: none; }
}
</style>
