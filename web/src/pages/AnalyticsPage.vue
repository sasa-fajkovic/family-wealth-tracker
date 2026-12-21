<script setup lang="ts">
import AssetMix from '../design/AssetMix.vue'
import NetWorthTrend from '../components/NetWorthTrend.vue'
import BalanceExplorer from '../design/BalanceExplorer.vue'
import InsightsHeading from '../design/InsightsHeading.vue'
import { ref, computed, defineAsyncComponent } from 'vue'
import { useRouter } from 'vue-router'
import SummaryDataTable from '../components/SummaryDataTable.vue'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import Button from 'primevue/button'
import EmptyState from '../components/ui/EmptyState.vue'
import InsightFilters from '../components/InsightFilters.vue'
import PageShell from '../components/ui/PageShell.vue'
import WealthTrendCards from '../components/WealthTrendCards.vue'
import { useInsights } from '../composables/useInsights'
import { formatShortMonth as monthLabel } from '../utils/format'

const WealthDetails = defineAsyncComponent(() => import('../components/WealthDetails.vue'))
const exploring = ref(false)

function toggleDetails(event: Event) {
  exploring.value = (event.currentTarget as HTMLDetailsElement).open
}

const {
  person, people, peopleError, peopleLoading, loadPeople,
  timeline, recorded: data, income: cashInflowData, loading, error, reload,
} = useInsights('wealth')
const router = useRouter()

function openMonth(month: string) {
  router.push({ path: '/monthly-update', query: person.value ? { month, person: person.value } : { month } })
}

const previousMonthLabel = computed(() => {
  const months = data.value?.months ?? []
  return monthLabel(months[months.length - 2])
})

</script>

<template>
  <PageShell class="insights insight-wealth">
      <InsightsHeading view="wealth" />
      <!-- Controls -->
      <InsightFilters :persons="people" />

      <!-- Errors / warnings -->
      <div v-if="error" class="mb-4">
        <Message severity="error" class="w-full">{{ $t('couldNotLoadAnalyticsData') }}</Message>
        <div class="mt-2">
          <Button :label="$t('retry')" text :disabled="loading" @click="reload" />
        </div>
      </div>
      <div v-if="peopleError" class="mb-3">
        <Message severity="warn" class="w-full text-sm">{{ $t('personFilterUnavailable') }} {{ peopleError }}</Message>
        <Button :label="$t('retry')" :aria-label="$t('retryPersonFilter')" text :disabled="peopleLoading" @click="loadPeople" />
      </div>

      <!-- Loading -->
      <template v-if="loading">
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <Skeleton v-for="i in 4" :key="i" height="72px" border-radius="8px" />
        </div>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <Skeleton height="320px" border-radius="8px" />
          <Skeleton height="320px" border-radius="8px" />
        </div>
        <Skeleton height="320px" border-radius="8px" class="mb-4" />
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <Skeleton height="320px" border-radius="8px" />
          <Skeleton height="320px" border-radius="8px" />
        </div>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <Skeleton height="320px" border-radius="8px" />
          <Skeleton height="320px" border-radius="8px" />
        </div>
      </template>

      <template v-else-if="data">
        <!-- Row 1: Net Worth Trend + Allocation Doughnut -->
        <div class="insight-hero grid gap-4 mb-4">
          <NetWorthTrend :timeline="timeline ?? data" @open="openMonth" />
          <AssetMix :data="data" />
        </div>

        <div class="insight-note">
          <span>{{ $t('changesIncludeNewAndRemovedItemsAsWell') }}</span>
          <SummaryDataTable :data="timeline ?? data" :title="$t('monthlyLabel')" />
        </div>
        <WealthTrendCards :data="timeline ?? data" class="insight-pair mb-4" @point-click="openMonth" />

        <BalanceExplorer :wealth="data" :income="cashInflowData" :people="people" />

        <details class="mb-4 insight-explore" @toggle="toggleDetails">
          <summary class="cursor-pointer font-semibold mb-3">{{ $t('exploreMore') }}</summary>
          <WealthDetails v-if="exploring" :key="person ?? undefined" :data="data" :timeline="timeline ?? data" :income="cashInflowData" :previous-month-label="previousMonthLabel" />
        </details>

        <!-- Empty state -->
        <EmptyState v-if="data.series.length === 0" icon="pi pi-chart-line" :title="$t('noDataAvailable')" :message="$t('addAssetsAndDataPointsToSeeAnalytics')" />
      </template>
  </PageShell>
</template>
