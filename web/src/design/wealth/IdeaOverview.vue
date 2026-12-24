<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import PlannedToggle from '../../components/ui/PlannedToggle.vue'
import WealthTrendCards from '../../components/WealthTrendCards.vue'
import { useInsights } from '../../composables/useInsights'
import { formatEur, formatMonth, monthLabel } from '../../utils/format'
import { recordedSummary } from '../../utils/observations'
import AssetMix from '../AssetMix.vue'
import BalanceExplorer from '../BalanceExplorer.vue'
import { difference } from '../projections/model'
import Change from './Change.vue'
import OwnList from './OwnList.vue'
import PersonSelect from './PersonSelect.vue'
import RangeTabs from './RangeTabs.vue'
import { useRange } from './range'
import { firstMonth, lineOf, recordedTimeline, rowsAt, sinceMonth } from './timeline'
import WealthHead from './WealthHead.vue'
import WealthPage from './WealthPage.vue'
import WideChart from './WideChart.vue'

defineProps<{ idea: number }>()
const { person, people, timeline: summary, loading, error, reload } = useInsights('wealth', 'max')
const { span, months } = useRange()
const router = useRouter()

const view = computed(() => {
  if (!summary.value?.months.length) return
  const timeline = recordedTimeline(summary.value)
  const { values } = lineOf(timeline)
  const { today } = timeline
  if (values[today] === null) return
  const start = Math.max(firstMonth(values), today - months.value)
  return {
    timeline, today, start,
    months: timeline.months.slice(start),
    values: values.slice(start),
    now: values[today],
    since: today > start ? difference(values[today], values[start]) : null,
    month: today > start ? difference(values[today], values[today - 1]) : null,
    rows: rowsAt(timeline, today, start),
    summary: sinceMonth(summary.value, start),
  }
})
function openMonth(month: string) {
  void router.push({ path: '/monthly-update', query: person.value ? { month, person: person.value } : { month } })
}
</script>

<template>
  <WealthPage>
    <div v-if="error" class="wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadAnalyticsData') }}</Message>
      <Button class="mt-2" :label="$t('retry')" text :disabled="loading" @click="reload" />
    </div>
    <template v-else-if="summary">
      <WealthHead :label="$t('netWorthLabel')" :amount="formatEur(view?.now ?? null)">
        <template v-if="view">
          <i18n-t v-if="view.since !== null" keypath="changeSinceMonth" scope="global"><template #change><Change :value="view.since" /></template><template #month>{{ formatMonth(view.months[0]) }}</template></i18n-t>
          <template v-if="view.month !== null"> · <i18n-t keypath="changeInMonth" scope="global"><template #change><Change :value="view.month" /></template><template #month>{{ monthLabel(+view.timeline.months[view.today].slice(5), 'long') }}</template></i18n-t></template>
        </template>
        <template #tools>
          <RangeTabs v-model="span" />
          <PersonSelect v-model="person" :people="people" />
          <PlannedToggle />
        </template>
      </WealthHead>
      <WideChart v-if="view" :label="$t('netWorthTrendChart')" :months="view.months" :values="view.values" :today="view.today - view.start" />
      <div class="wide-field" :aria-busy="loading">
        <p v-if="!view" class="wealth-none"><RouterLink class="wt-link-button" to="/monthly-update">{{ $t('recordBalances') }}</RouterLink></p>
        <template v-else-if="idea === 1">
          <div class="wealth-parts">
            <AssetMix :data="recordedSummary(view.summary)" />
            <WealthTrendCards :data="view.summary" class="insight-pair" @point-click="openMonth" />
          </div>
          <p class="insight-note">{{ $t('changesIncludeNewAndRemovedItemsAsWell') }}</p>
          <BalanceExplorer :summary="recordedSummary(view.summary)" :people="people" />
        </template>
        <OwnList v-else :title="$t('ownAndOwe')" :note="view.since === null ? undefined : $t('changeSince') + ' ' + formatMonth(view.months[0])" :rows="view.rows"
          :to="row => ({ path: '/data-points', query: { category: row.id } })" />
      </div>
    </template>
    <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
  </WealthPage>
</template>
