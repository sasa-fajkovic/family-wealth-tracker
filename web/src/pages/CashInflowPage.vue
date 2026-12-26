<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowRight } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { tr } from '../i18n'
import IncomeSources from '../components/IncomeSources.vue'
import ActionLink from '../components/ui/ActionLink.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import PageShell from '../components/ui/PageShell.vue'
import PlannedToggle from '../components/ui/PlannedToggle.vue'
import { chosenMonth, useMonthLink } from '../composables/chosenMonth'
import { useInsights } from '../composables/useInsights'
import { useSharedFilters } from '../composables/useSharedFilters'
import { useTheme } from '../composables/useTheme'
import InsightsHeading from '../design/InsightsHeading.vue'
import { difference } from '../design/projections/model'
import Change from '../design/wealth/Change.vue'
import PersonSelect from '../design/wealth/PersonSelect.vue'
import RangeTabs from '../design/wealth/RangeTabs.vue'
import WealthHead from '../design/wealth/WealthHead.vue'
import WideChart from '../design/wealth/WideChart.vue'
import '../design/wealth/wealth.css'
import { currentMonth } from '../utils/budget'
import { formatEur, formatMonth } from '../utils/format'
import { formatWholeEur } from '../utils/formatters'
import { incomeHistory, type IncomeGrouping } from '../utils/income'

const {
  person, people, peopleError, peopleLoading, loadPeople, showPlanned,
  summary, loading, error, reload,
} = useInsights('income')
const { range } = useSharedFilters()
const { personColors } = useTheme()
const excluded = ref<Set<string>>(new Set())
const monthLink = useMonthLink()
const route = useRoute()
const router = useRouter()
const groupNames = { person: tr('person'), type: tr('category'), source: tr('source') }
const grouping = ref<IncomeGrouping>(person.value ? 'source' : 'person')
const groupings = computed<IncomeGrouping[]>(() => person.value ? ['type', 'source'] : ['person', 'type', 'source'])
watch(person, value => {
  if (grouping.value === 'type') return
  grouping.value = value ? 'source' : 'person'
  excluded.value = new Set()
})
watch(grouping, () => { excluded.value = new Set() })

const month = computed(() => summary.value?.current_month ?? currentMonth())
const history = computed(() => summary.value
  ? incomeHistory(summary.value, people.value, person.value, excluded.value, personColors.value, grouping.value)
  : null)
const change = computed(() => history.value ? difference(history.value.latest, history.value.previous) : null)
const period = computed(() => {
  const [from, to] = [history.value?.chart.months[0], month.value]
  return !from || from >= to ? formatMonth(to, 'short') : `${formatMonth(from, 'short')} – ${formatMonth(to, 'short')}`
})
const plan = computed(() => `/budget?month=${chosenMonth(route.query.month)}&focus=income`)

function select(id: string) {
  if (grouping.value === 'person') person.value = id
  else if (!excluded.value.delete(id)) excluded.value.add(id)
}
</script>

<template>
  <PageShell class="insights wide-page wealth-page">
    <InsightsHeading />
    <div v-if="peopleError" class="wealth-wait mb-4">
      <Message severity="warn" class="w-full">{{ $t('personFilterAndIncomeDrilldownUnavailable') }} {{ peopleError }}</Message>
      <Button class="mt-2" :label="$t('retry')" :aria-label="$t('retryPeopleAndItems')" text :disabled="peopleLoading" @click="loadPeople" />
    </div>
    <WealthHead :label="$t('incomeIn', { month: formatMonth(month) })" :amount="formatEur(history?.latest ?? null)">
      <template v-if="history?.recorded">
        <template v-if="change !== null"><Change :value="change" /> {{ $t('vsLastMonth') }} · </template>
        <span class="income-average">{{ $t('monthlyAverage') }} <b>{{ formatWholeEur(history.average) }}</b></span>
        <template v-if="history.missing"> · {{ $t('monthsRecordedCount', { recorded: history.recorded, count: history.end }, history.end) }}</template>
      </template>
      <span v-if="showPlanned && history?.rows.length && !history.noneSelected && !history.future" role="status">
        <template v-if="history.recorded"> · </template>{{ $t(grouping === 'type' ? 'noFutureByCategory' : 'noFutureBySource') }}
      </span>
      <template #tools>
        <RangeTabs v-model="range" />
        <PersonSelect v-model="person" :people="people" />
        <PlannedToggle />
      </template>
    </WealthHead>
    <div v-if="error" class="wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadDataLabel') }}</Message>
      <Button class="mt-2" :label="$t('retry')" text :disabled="loading" @click="reload" />
    </div>
    <template v-else-if="history">
      <div v-if="history.rows.length" class="income-chart">
        <WideChart :label="$t('monthlyIncomeLabel')" :months="history.chart.months" :values="history.chart.totals" :split="history.chart.series" :today="history.end - 1" joined from-zero :inert="history.noneSelected"
          @open="router.push({ path: '/budget', query: { month: $event, focus: 'income' } })" />
        <p v-if="history.noneSelected">{{ $t(grouping === 'type' ? 'noCategoriesSelected' : 'noSourcesSelected') }}</p>
      </div>
      <div class="wide-field" :aria-busy="loading">
        <EmptyState v-if="!history.rows.length" class="wt-card" icon="pi pi-wallet" :title="$t('noIncomeDataYet')">
          <span>{{ $t('typeYourIncomeInThePlan') }}</span>
          <span class="income-next">
            <RouterLink class="wt-link-button" :to="plan">{{ $t('planIncome') }}</RouterLink>
            <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')">{{ $t('addIncomeSource') }}</ActionLink>
          </span>
        </EmptyState>
        <IncomeSources v-else :history="history" :period="period" @select="select" @reset="excluded.clear()">
          <div class="income-groups" role="group" :aria-label="$t('groupIncomeBy')">
            <button v-for="group in groupings" :key="group" type="button" :aria-pressed="grouping === group" @click="grouping = group">{{ groupNames[group] }}</button>
          </div>
          <template #foot><RouterLink :to="plan">{{ $t('planIncome') }}<ArrowRight aria-hidden="true" /></RouterLink></template>
        </IncomeSources>
      </div>
    </template>
    <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
  </PageShell>
</template>

<style scoped>
.income-average { white-space: nowrap; }
.income-average b { color: var(--wt-text); font-weight: 640; font-variant-numeric: tabular-nums; }
.income-chart { position: relative; }
.income-chart p { position: absolute; inset: 0 0 2.45rem; display: grid; place-items: center; color: var(--wt-text-muted); }
.income-groups { display: flex; flex-wrap: wrap; gap: .3rem; margin-block: -.2rem .6rem; font-size: .86rem; }
.income-groups button { padding: .55rem .85rem; border-radius: var(--wt-radius); color: var(--wt-text); font-weight: 550; }
.income-groups button:hover { background: var(--wt-hover); }
.income-groups button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); }
.income-next { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; }
</style>
