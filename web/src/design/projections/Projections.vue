<script setup lang="ts">
import { formatYears, tr } from '../../i18n'
import { useMonthLink } from '../month'
import { computed, defineAsyncComponent, ref } from 'vue'
import { onBeforeRouteUpdate, useRoute } from 'vue-router'
import { CalendarRange, ChartPie, ChevronDown, Settings2 } from '@lucide/vue'
import Select from 'primevue/select'
import PageShell from '../../components/ui/PageShell.vue'
import InsightsHeading from '../InsightsHeading.vue'
import Timeline from './Timeline.vue'
import Mix from './Mix.vue'
import Assumptions from './Assumptions.vue'
import type { ForecastPath } from './model'
import { useForecasts } from './useForecasts'
import './forecast.css'

const PlanningScenario = defineAsyncComponent(() => import('../../components/planning/PlanningScenario.vue'))
const planner = ref<{ confirmDiscard: () => boolean }>()
const views = [
  { id: 'timeline', name: tr('byYear'), icon: CalendarRange },
  { id: 'mix', name: tr('assetMix'), icon: ChartPie },
] as const
const monthLink = useMonthLink()
const route = useRoute()
const view = computed(() => route.query.view === 'planning' ? 'planning' : views.find(v => v.id === route.query.view)?.id ?? views[0].id)
onBeforeRouteUpdate(to => {
  if (view.value === 'planning' && to.query.view !== 'planning') return planner.value?.confirmDiscard() !== false
})
const { years, scenario, hidden, data, loading, error, retry, options, forecasts, selected, debts, debtIncluded, toggle, toggleDebt } = useForecasts(() => view.value !== 'planning')
const showOptions = ref(false)
const horizons = Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: formatYears(i + 1) }))
const rateLabel = ({ name, rates }: ForecastPath) => rates ? name + ', ' + rates : name
const title = computed(() => hidden.value.size ? tr('selectedBalances') : tr('netWorthLabel'))
</script>

<template>
  <PageShell class="insights forecast-page">
    <InsightsHeading view="projections" />
    <div class="fc-toolbar">
      <nav class="fc-nav" :aria-label="$t('projectionViews')">
        <RouterLink v-for="v in views" :key="v.id" :to="monthLink({ path: '/projections', query: { view: v.id } })"
          :aria-current="view === v.id ? 'page' : undefined">
          <component :is="v.icon" />{{ v.name }}
        </RouterLink>
      </nav>
      <div v-if="view !== 'planning'" class="fc-tools">
        <Select v-model="years" :options="horizons" option-label="label" option-value="value" :aria-label="$t('yearsAhead')" />
        <Select v-model="scenario" :options="forecasts" :option-label="rateLabel" option-value="id" scroll-height="22rem" :aria-label="$t('growthRates')">
          <template #value>{{ selected?.name }}</template>
          <template #option="{ option }"><span class="fc-rate">{{ option.name }}<small v-if="option.rates">{{ option.rates }}</small></span></template>
        </Select>
        <button class="fc-control" :class="{ filtered: hidden.size }" :aria-expanded="showOptions" aria-controls="forecast-inclusion" @click="showOptions = !showOptions">
          <Settings2 /><span class="fc-option-name">{{ hidden.size ? $t('countOfTotal', { count: options.length - hidden.size, total: options.length }) : $t('allCategories') }}</span><ChevronDown />
        </button>
      </div>
    </div>
    <PlanningScenario v-if="view === 'planning'" ref="planner" />
    <template v-else>
      <section v-show="showOptions" id="forecast-inclusion" class="fc-card fc-options" :aria-label="$t('includedCategories')">
        <button v-for="o in options" :key="o.id" class="fc-control" :aria-pressed="!hidden.has(o.id)" @click="toggle(o.id)">
          <i class="fc-dot" :style="{ background: o.color }" />{{ o.name }}
        </button>
        <button v-if="debts.length" class="fc-link" @click="toggleDebt">{{ debtIncluded ? $t('excludeDebts') : $t('includeDebts') }}</button>
        <button v-if="hidden.size" class="fc-link" @click="hidden.clear()">{{ $t('showAll') }}</button>
      </section>
      <div v-if="error" class="fc-card" role="alert">{{ error }} <button class="fc-link" @click="retry++">{{ $t('tryAgain') }}</button></div>
      <div v-else-if="loading && !data" class="fc-card fc-loading" role="status">{{ $t('loadingProjections') }}</div>
      <template v-else-if="selected && data">
        <div v-if="!selected.plan.series.length" class="fc-card">
          <template v-if="hidden.size">{{ $t('chooseAtLeastOneCategory') }} <button class="fc-link" @click="hidden.clear()">{{ $t('showAll') }}</button></template>
          <template v-else>{{ $t('addABalanceToStartExploringYourFuture') }} <RouterLink class="fc-link" :to="monthLink('/monthly-update')">{{ $t('updateBalances') }}</RouterLink></template>
        </div>
        <div v-else class="fc-content" :aria-busy="loading">
          <p v-for="issue in data.issues" :key="issue" class="fc-notice">{{ issue }}</p>
          <p v-if="!selected.plan.bridge" class="fc-notice">{{ $t('yourForecastIncludesDifferentAssetsFromYourCurrent') }}</p>
          <p v-if="selected.plan.values.every(v => v === null)" class="fc-notice">{{ $t('noFutureValuesForThisSelectionCheckThe') }}</p>
          <Timeline v-if="view === 'timeline'" :path="selected" mode="area" :title="title" />
          <Mix v-else-if="view === 'mix'" :path="selected" :title="title" />
        </div>
        <Assumptions :data="data.forecasts[scenario] ?? data.forecasts.base" :categories="data.categories" :assets="data.assets"
          :hidden="hidden" :multiplier="selected.multiplier" />
      </template>
    </template>
  </PageShell>
</template>
