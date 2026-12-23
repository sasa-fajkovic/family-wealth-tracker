<script setup lang="ts">
import AssetMix from '../design/AssetMix.vue'
import NetWorthTrend from '../components/NetWorthTrend.vue'
import BalanceExplorer from '../design/BalanceExplorer.vue'
import InsightsHeading from '../design/InsightsHeading.vue'
import { useRouter } from 'vue-router'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import Button from 'primevue/button'
import EmptyState from '../components/ui/EmptyState.vue'
import InsightFilters from '../components/InsightFilters.vue'
import PageShell from '../components/ui/PageShell.vue'
import WealthTrendCards from '../components/WealthTrendCards.vue'
import { useInsights } from '../composables/useInsights'

const {
  person, people, peopleError, peopleLoading, loadPeople,
  timeline, recorded: data, loading, error, reload,
} = useInsights('wealth')
const router = useRouter()

function openMonth(month: string) {
  router.push({ path: '/monthly-update', query: person.value ? { month, person: person.value } : { month } })
}
</script>

<template>
  <PageShell class="insights insight-wealth wide-page">
    <div class="wide-top">
      <InsightsHeading view="wealth" />
      <InsightFilters :persons="people" />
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
      <Skeleton v-if="loading" height="9rem" border-radius="1rem" />
    </div>

    <NetWorthTrend v-if="data && !loading" :timeline="timeline ?? data" @open="openMonth" />
    <div v-if="loading || data" class="wide-field">
      <Skeleton v-if="loading" height="24rem" border-radius="1rem" />
      <template v-else-if="data">
        <div class="wealth-parts">
          <AssetMix :data="data" />
          <WealthTrendCards :data="timeline ?? data" class="insight-pair" @point-click="openMonth" />
        </div>
        <p class="insight-note">{{ $t('changesIncludeNewAndRemovedItemsAsWell') }}</p>
        <BalanceExplorer :summary="data" :people="people" />
        <EmptyState v-if="data.series.length === 0" icon="pi pi-chart-line" :title="$t('noDataAvailable')" :message="$t('addAssetsAndDataPointsToSeeAnalytics')" />
      </template>
    </div>
  </PageShell>
</template>
