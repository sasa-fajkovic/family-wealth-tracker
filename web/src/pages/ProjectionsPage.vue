<script setup lang="ts">
import { computed, watch } from 'vue'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import { ArrowRight } from '@lucide/vue'
import { formatYears } from '../i18n'
import { formatMonth } from '../utils/format'
import { formatWholeEur } from '../utils/formatters'
import { useMonthLink } from '../composables/chosenMonth'
import { difference, scenarios } from '../design/projections/model'
import { horizons, useForecasts } from '../composables/useForecasts'
import { provideFullCard } from '../composables/useFullCard'
import { useQuery } from '../composables/useQuery'
import '../design/projections/forecast.css'
import Change from '../design/wealth/Change.vue'
import ChartTop from '../design/wealth/ChartTop.vue'
import OwnList from '../design/wealth/OwnList.vue'
import RateTabs from '../design/wealth/RateTabs.vue'
import { firstMonth, forecastTimeline, lineOf, notCounted, rowsAt } from '../design/wealth/timeline'
import WealthFigure from '../design/wealth/WealthFigure.vue'
import WealthPage from '../design/wealth/WealthPage.vue'
import { yearSpans } from '../design/wealth/wide'
import WideChart from '../design/wealth/WideChart.vue'

const monthLink = useMonthLink()
const { years, scenario, answer, forecast, issues, loading, error, retry } = useForecasts()
const choices = horizons.map(value => ({ value, label: formatYears(value) }))
const picked = useQuery()('year')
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
const filters = computed(() => [shown.value && formatMonth(shown.value.month), scenario.value !== 'base' && scenarios.find(({ id }) => id === scenario.value)?.name].filter(Boolean).join(' · '))
const card = provideFullCard(() => shown.value?.rows.length ? ['own'] : [])
watch(() => shown.value?.years, years => { if (years && picked.value && !years.includes(picked.value)) picked.value = null })
</script>

<template>
  <WealthPage :bare="!!card">
    <div v-if="error" class="wealth-wait fc-card" role="alert">{{ error }} <button class="fc-link" @click="retry++">{{ $t('tryAgain') }}</button></div>
    <div v-else-if="!answer || !forecast" class="wealth-wait" role="status" :aria-label="$t('loadingProjections')"><Skeleton height="24rem" border-radius="1rem" /></div>
    <template v-else>
      <ChartTop v-if="!card" :charted="!!shown">
        <template #figures>
          <WealthFigure :label="$t('netWorthLabel') + (shown ? ' · ' + formatMonth(shown.month) : '')" :amount="formatWholeEur(shown?.value ?? null)">
            <i18n-t v-if="shown && shown.change !== null" keypath="fromTodayWithoutSavings" scope="global"><template #change><Change :value="shown.change" /></template></i18n-t>
          </WealthFigure>
        </template>
        <template #tools>
          <RateTabs v-model="scenario" :alternatives="answer.alternatives" />
          <Select v-model="years" class="years" :options="choices" option-label="label" option-value="value" :aria-label="$t('yearsAhead')" />
        </template>
        <template #default="{ covers }">
          <WideChart v-if="shown" :known="{ last: shown.today, now: shown.today }" :covers="covers" :label="$t('netWorthLabel') + ' ' + $t('byMonth')" :months="shown.months" :values="shown.values" :today="shown.today" :joined="shown.joined" :marked="shown.marked" :tint="shown.tint" :years="shown.years" :year="shown.year" @update:year="picked = $event ?? null" />
        </template>
      </ChartTop>
      <div class="wide-field" :aria-busy="loading">
        <p v-for="issue in issues" :key="issue" class="fc-notice">{{ issue }}</p>
        <p v-if="shown && !shown.joined" class="fc-notice">{{ $t('countedOnlyTodayOrLater', { names: shown.apart.join(', ') }) }}</p>
        <OwnList v-if="shown?.rows.length" :shows="filters" :title="$t('wouldOwnAndOwe', { year: shown.year })" :note="$t('changeFromToday')" :rows="shown.rows">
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
@media (max-width: 640px) {
  .wealth-page .wealth-tools > .years { flex-basis: 5.5rem; }
}
</style>
