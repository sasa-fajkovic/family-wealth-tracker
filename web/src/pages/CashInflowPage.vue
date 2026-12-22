<script setup lang="ts">
import ActionLink from '../components/ui/ActionLink.vue'
import { useMonthLink } from '../design/month'
import InsightsHeading from '../design/InsightsHeading.vue'
import { ref, computed, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { incomeHistory, type IncomePoint, type IncomeGrouping } from '../utils/income'
import EmptyState from '../components/ui/EmptyState.vue'
import InsightFilters from '../components/InsightFilters.vue'
import PageShell from '../components/ui/PageShell.vue'
import IncomePanel from '../design/IncomePanel.vue'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import Button from 'primevue/button'
import { useTheme } from '../composables/useTheme'
import { useInsights } from '../composables/useInsights'
import { formatMonth } from '../utils/format'

const {
  person, people, peopleError, peopleLoading, loadPeople, showPlanned,
  timeline: data, loading, error, reload,
} = useInsights('income')
const { personColors } = useTheme()
const excludedGroups = ref<Set<string>>(new Set())
const monthLink = useMonthLink()
const router = useRouter()
const grouping = ref<IncomeGrouping>('person')
const groupOptions = computed<IncomeGrouping[]>(() => person.value ? ['type', 'source'] : ['person', 'type', 'source'])
watch(person, value => {
  if (grouping.value !== 'type') grouping.value = value ? 'source' : 'person'
})
watch(grouping, () => { excludedGroups.value = new Set() })
watch(person, () => {
  if (grouping.value !== 'type') excludedGroups.value = new Set()
})

const history = computed(() => data.value
  ? incomeHistory(data.value, people.value, person.value, excludedGroups.value, personColors.value, grouping.value)
  : null)
const isEmpty = computed(() => history.value?.rows.length === 0)
const actualRange = computed(() => {
  const snapshot = history.value
  if (!snapshot?.end) return null
  const { months, current_month } = snapshot.chart
  return `${formatMonth(months[0], 'short')} – ${formatMonth(current_month, 'short')}`
})

function selectRow(id: string) {
  if (grouping.value === 'person') {
    person.value = id
    return
  }
  const sources = excludedGroups.value
  if (sources.has(id)) sources.delete(id)
  else sources.add(id)
}

function onChartPointClick({ monthIndex, series }: IncomePoint) {
  if (loading.value) return
  const month = history.value?.chart.months[monthIndex]?.slice(0, 7)
  if (!month) return
  const query: Record<string, string> = { month, type: 'cash-inflow' }
  if (person.value) query.person = person.value
  if (series?.categoryId) query.category = series.categoryId
  if (series && grouping.value === 'person') query.person = series.id
  router.push({ path: '/monthly-update', query })
}
</script>

<template>
  <PageShell class="insights insight-income">
    <InsightsHeading view="income" />
      <InsightFilters :persons="people" />

      <div v-if="error" class="mb-4">
        <Message severity="error" class="w-full">{{ $t('couldNotLoadDataLabel') }}</Message>
        <div class="mt-2">
          <Button :label="$t('retry')" text :disabled="loading" @click="reload" />
        </div>
      </div>

      <div v-if="peopleError" class="mb-4">
        <Message severity="warn" class="w-full">{{ $t('personFilterAndIncomeDrilldownUnavailable') }} {{ peopleError }}</Message>
        <Button :label="$t('retry')" :aria-label="$t('retryPeopleAndItems')" text :disabled="peopleLoading" @click="loadPeople" />
      </div>

      <Skeleton v-if="loading && !data" height="420px" border-radius="8px" />

      <EmptyState v-else-if="isEmpty" class="wt-card" icon="pi pi-wallet" :title="$t('noIncomeDataYet')">

          <span>{{ $t('addTheAmountYouReceivedOrCreateA') }}</span>
          <span class="income-next">
            <RouterLink class="wt-link-button" :to="monthLink('/monthly-update?type=cash-inflow')">{{ $t('recordIncome') }}</RouterLink>
            <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')">{{ $t('addIncomeSource') }}</ActionLink>
          </span>

      </EmptyState>

      <template v-else-if="history">
        <div class="income-groups" role="group" :aria-label="$t('groupIncomeBy')">
          <span>{{ $t('groupBy') }}</span>
          <button v-for="group in groupOptions" :key="group" type="button" :aria-pressed="grouping === group" @click="grouping = group">{{ group === 'type' ? $t('category') : group[0].toUpperCase() + group.slice(1) }}</button>
        </div>
        <IncomePanel
          :history="history" :period="actualRange"
          chart-type="trend" :future="showPlanned" :aria-busy="loading"
          @select="selectRow" @reset="excludedGroups.clear()" @point-click="onChartPointClick"
        />
      </template>
      <div class="house-callout">
        <span>{{ $t('incomeHistoryUsesRecordedAmountsManageWhatYou') }}</span>
        <RouterLink :to="monthLink('/budget?focus=income')">{{ $t('planIncome') }}</RouterLink>
      </div>
  </PageShell>
</template>

<style scoped>
.income-groups { display:flex; flex-wrap:wrap; align-items:center; gap:.3rem; margin-bottom:1rem; font-size:.86rem }
.income-groups span { color:var(--wt-text-muted); margin-right:.35rem }
.income-groups button { color:var(--wt-text); padding:.55rem .85rem; border-radius:var(--wt-radius); font-weight:550 }
.income-groups button:hover { background:var(--wt-hover) }
.income-groups button[aria-pressed=true] { color:var(--wt-accent); background:var(--wt-selected) }
</style>
