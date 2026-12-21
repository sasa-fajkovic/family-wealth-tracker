<script setup lang="ts">
import { useMonthLink } from '../design/month'
import InsightsHeading from '../design/InsightsHeading.vue'
import { ref, computed, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { incomeHistory, type IncomePoint } from '../utils/income'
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
const disabledSourceIds = ref<Set<string>>(new Set())
const monthLink = useMonthLink()
const router = useRouter()
watch(person, () => { disabledSourceIds.value = new Set() })

const history = computed(() => data.value
  ? incomeHistory(data.value, people.value, person.value, disabledSourceIds.value, personColors.value)
  : null)
const isEmpty = computed(() => history.value?.rows.length === 0)
const actualRange = computed(() => {
  const snapshot = history.value
  if (!snapshot?.end) return null
  const { months, current_month } = snapshot.chart
  return `${formatMonth(months[0], 'short')} – ${formatMonth(current_month, 'short')}`
})

function selectRow(id: string) {
  if (!person.value) {
    person.value = id
    return
  }
  const sources = disabledSourceIds.value
  if (sources.has(id)) sources.delete(id)
  else sources.add(id)
}

function onChartPointClick({ monthIndex, series }: IncomePoint) {
  if (loading.value) return
  const month = history.value?.chart.months[monthIndex]?.slice(0, 7)
  if (!month) return
  const query: Record<string, string> = { month, type: 'cash-inflow' }
  if (person.value) {
    query.person = person.value
    if (series?.categoryId) query.category = series.categoryId
  } else if (series) query.person = series.id
  router.push({ path: '/monthly-update', query })
}
</script>

<template>
  <PageShell class="insights insight-income">
    <InsightsHeading view="income" />
      <InsightFilters :persons="people" />

      <div v-if="error" class="mb-4">
        <Message severity="error" class="w-full">Could not load data.</Message>
        <div class="mt-2">
          <Button label="Retry" text :disabled="loading" @click="reload" />
        </div>
      </div>

      <div v-if="peopleError" class="mb-4">
        <Message severity="warn" class="w-full">Person filter and income drilldown unavailable: {{ peopleError }}</Message>
        <Button label="Retry" aria-label="Retry people and items" text :disabled="peopleLoading" @click="loadPeople" />
      </div>

      <Skeleton v-if="loading && !data" height="420px" border-radius="8px" />

      <EmptyState v-else-if="isEmpty" class="wt-card" icon="pi pi-wallet" title="No income data yet">

          <span>Add the amount you received or create a new income source.</span>
          <span class="income-next">
            <RouterLink class="wt-link-button" :to="monthLink('/monthly-update?type=cash-inflow')">Record income</RouterLink>
            <RouterLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')">Add income source</RouterLink>
          </span>

      </EmptyState>

      <template v-else-if="history">
        <IncomePanel
          :history="history" :individual="!!person" :period="actualRange"
          chart-type="trend" :future="showPlanned" :aria-busy="loading"
          @select="selectRow" @reset="disabledSourceIds.clear()" @point-click="onChartPointClick"
        />
      </template>
      <div class="house-callout">
        <span>Income history uses recorded amounts. Manage what you expect to receive in the monthly budget.</span>
        <RouterLink :to="monthLink('/budget?focus=income')">Plan income</RouterLink>
      </div>
  </PageShell>
</template>
