<script setup lang="ts">
import { computed, ref } from 'vue'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import { ArrowRight } from '@lucide/vue'
import { formatYears } from '../../i18n'
import { formatMonth } from '../../utils/format'
import { formatWholeEur } from '../../utils/formatters'
import { useMonthLink } from '../../composables/chosenMonth'
import { difference } from '../projections/model'
import { useForecasts } from '../../composables/useForecasts'
import '../projections/forecast.css'
import Change from './Change.vue'
import OwnList from './OwnList.vue'
import RateTabs from './RateTabs.vue'
import { firstMonth, forecastTimeline, lineOf, notCounted, rowsAt } from './timeline'
import WealthHead from './WealthHead.vue'
import WealthPage from './WealthPage.vue'
import { yearSpans } from './wide'
import WideChart from './WideChart.vue'

const monthLink = useMonthLink()
const { years, scenario, answer, forecast, issues, loading, error, retry } = useForecasts()
const horizons = Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: formatYears(i + 1) }))
const picked = ref<string>()
const timeline = computed(() => answer.value && forecast.value && forecastTimeline(forecast.value, answer.value))
const shown = computed(() => {
  if (!timeline.value || !answer.value) return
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
    out: notCounted(timeline.value, at, answer.value), apart: timeline.value.holdings.filter(holding => !holding.joined).map(({ name }) => name),
  }
})
</script>

<template>
  <WealthPage>
    <div v-if="error" class="wealth-wait fc-card" role="alert">{{ error }} <button class="fc-link" @click="retry++">{{ $t('tryAgain') }}</button></div>
    <div v-else-if="!answer || !forecast" class="wealth-wait" role="status" :aria-label="$t('loadingProjections')"><Skeleton height="24rem" border-radius="1rem" /></div>
    <template v-else>
      <WealthHead :label="$t('netWorthLabel') + (shown ? ' · ' + formatMonth(shown.month) : '')" :amount="formatWholeEur(shown?.value ?? null)">
        <i18n-t v-if="shown && shown.change !== null" keypath="fromTodayWithoutSavings" scope="global"><template #change><Change :value="shown.change" /></template></i18n-t>
        <template #tools>
          <Select v-model="years" class="years" :options="horizons" option-label="label" option-value="value" :aria-label="$t('yearsAhead')" />
          <RateTabs v-model="scenario" :alternatives="answer.alternatives" />
          <RouterLink class="what-if-link" :to="monthLink({ path: '/projections', query: { view: 'planning' } })">{{ $t('whatIf') }}<ArrowRight aria-hidden="true" /></RouterLink>
        </template>
      </WealthHead>
      <WideChart v-if="shown" :label="$t('netWorthLabel') + ' ' + $t('byMonth')" :months="shown.months" :values="shown.values" :today="shown.today" :joined="shown.joined" :marked="shown.marked" :tint="shown.tint" :years="shown.years" :year="shown.year" @update:year="picked = $event" />
      <div class="wide-field" :aria-busy="loading">
        <p v-for="issue in issues" :key="issue" class="fc-notice">{{ issue }}</p>
        <p v-if="shown && !shown.joined" class="fc-notice">{{ $t('countedOnlyTodayOrLater', { names: shown.apart.join(', ') }) }}</p>
        <OwnList v-if="shown?.rows.length" :title="$t('wouldOwnAndOwe', { year: shown.year })" :note="$t('changeFromToday')" :rows="shown.rows" later>
          <footer class="own-foot">
            <span v-if="shown.out.length">{{ $t('notInForecast', { names: shown.out.join(', ') }) }}</span>
            <RouterLink :to="monthLink('/admin?view=categories')">{{ $t('manageRates') }}<ArrowRight aria-hidden="true" /></RouterLink>
          </footer>
        </OwnList>
        <p v-else class="wt-card wealth-none">{{ $t('addABalanceToStartExploringYourFuture') }} <RouterLink class="fc-link" :to="monthLink('/monthly-update')">{{ $t('updateBalances') }}</RouterLink></p>
      </div>
    </template>
  </WealthPage>
</template>

<style scoped>
.own-foot { display: flex; flex-wrap: wrap; align-items: center; gap: .1rem 1.5rem; margin-bottom: -.6rem; padding-top: .45rem; border-top: 1px solid var(--wt-surface-border); color: var(--wt-text-muted); font-size: .82rem; }
.own-foot span { flex: 1 1 8rem; min-width: 0; overflow-wrap: anywhere; }
.own-foot a { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.75rem; margin-left: auto; color: var(--wt-text); font-weight: 600; }
.own-foot a:hover { text-decoration: underline; }
.own-foot svg { width: 1rem; height: 1rem; }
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
