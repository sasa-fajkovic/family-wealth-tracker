<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { chosenMonth, useMonthLink } from '../composables/chosenMonth'
import InsightsHeading from '../design/InsightsHeading.vue'
import { ref, computed, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowRight } from '@lucide/vue'
import { incomeHistory, type IncomeGrouping } from '../utils/income'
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
  summary: data, loading, error, reload,
} = useInsights('income')
const { personColors } = useTheme()
const excludedGroups = ref<Set<string>>(new Set())
const monthLink = useMonthLink()
const route = useRoute()
const router = useRouter()
const groupNames = { person: tr('person'), type: tr('category'), source: tr('source') }
const grouping = ref<IncomeGrouping>(person.value ? 'source' : 'person')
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

function planLink(month: string) {
  return `/budget?month=${month}&focus=income`
}
</script>

<template>
  <PageShell class="insights insight-income">
    <InsightsHeading />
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

          <span>{{ $t('typeYourIncomeInThePlan') }}</span>
          <span class="income-next">
            <RouterLink class="wt-link-button" :to="planLink(chosenMonth(route.query.month))">{{ $t('planIncome') }}</RouterLink>
            <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')">{{ $t('addIncomeSource') }}</ActionLink>
          </span>

      </EmptyState>

      <template v-else-if="history">
        <div class="income-groups" role="group" :aria-label="$t('groupIncomeBy')">
          <span>{{ $t('groupBy') }}</span>
          <button v-for="group in groupOptions" :key="group" type="button" :aria-pressed="grouping === group" @click="grouping = group">{{ groupNames[group] }}</button>
        </div>
        <IncomePanel
          :history="history" :period="actualRange"
          :future="showPlanned" :aria-busy="loading"
          @select="selectRow" @reset="excludedGroups.clear()" @open="router.push(planLink($event))"
        />
        <div class="house-callout">
          <span>{{ $t('incomeComesFromThePlan') }}</span>
          <RouterLink :to="planLink(chosenMonth(route.query.month))">{{ $t('planIncome') }}<ArrowRight aria-hidden="true" /></RouterLink>
        </div>
      </template>
  </PageShell>
</template>

<style scoped>
.income-groups { display:flex; flex-wrap:wrap; align-items:center; gap:.3rem; margin-bottom:1rem; font-size:.86rem }
.income-groups span { color:var(--wt-text-muted); margin-right:.35rem }
.income-groups button { color:var(--wt-text); padding:.55rem .85rem; border-radius:var(--wt-radius); font-weight:550 }
.income-groups button:hover { background:var(--wt-hover) }
.income-groups button[aria-pressed=true] { color:var(--wt-accent); background:var(--wt-selected) }
@media (max-width: 639px) { .income-groups { gap:.15rem } .income-groups button { padding-inline:.55rem } }
</style>
