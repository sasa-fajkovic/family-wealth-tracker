<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import PlannedToggle from '../components/ui/PlannedToggle.vue'
import { useInsights } from '../composables/useInsights'
import { spans, useSharedFilters } from '../composables/useSharedFilters'
import { formatEur, formatMonth, monthLabel } from '../utils/format'
import { useMonthLink } from '../composables/chosenMonth'
import { difference } from '../design/projections/model'
import Change from '../design/wealth/Change.vue'
import OwnList from '../design/wealth/OwnList.vue'
import PersonSelect from '../design/wealth/PersonSelect.vue'
import RangeTabs from '../design/wealth/RangeTabs.vue'
import { firstMonth, lineOf, recordedTimeline, rowsAt } from '../design/wealth/timeline'
import WealthHead from '../design/wealth/WealthHead.vue'
import WealthPage from '../design/wealth/WealthPage.vue'
import WideChart from '../design/wealth/WideChart.vue'

const monthLink = useMonthLink()
const router = useRouter()
const { person, people, peopleError, peopleLoading, loadPeople, summary, loading, error, reload } = useInsights('wealth')
const { range } = useSharedFilters()

const shown = computed(() => {
  if (!summary.value?.months.length) return
  const timeline = recordedTimeline(summary.value)
  const { values } = lineOf(timeline)
  const { today } = timeline
  if (values[today] === null) return
  const start = Math.max(firstMonth(values), today - spans[range.value])
  return {
    months: timeline.months.slice(start),
    values: values.slice(start),
    today: today - start,
    now: values[today],
    since: today > start ? difference(values[today], values[start]) : null,
    month: today > start ? difference(values[today], values[today - 1]) : null,
    name: monthLabel(+timeline.months[today].slice(5), 'long'),
    rows: rowsAt(timeline, today, start),
  }
})
</script>

<template>
  <WealthPage>
    <div v-if="peopleError" class="wealth-wait mb-4">
      <Message severity="warn" class="w-full">{{ $t('personFilterUnavailable') }} {{ peopleError }}</Message>
      <Button class="mt-2" :label="$t('retry')" :aria-label="$t('retryPersonFilter')" text :disabled="peopleLoading" @click="loadPeople" />
    </div>
    <WealthHead :label="$t('netWorthLabel')" :amount="formatEur(shown?.now ?? null)">
      <template v-if="shown">
        <i18n-t v-if="shown.since !== null" keypath="changeSinceMonth" scope="global"><template #change><Change :value="shown.since" /></template><template #month>{{ formatMonth(shown.months[0]) }}</template></i18n-t>
        <template v-if="shown.month !== null"> · <i18n-t keypath="changeInMonth" scope="global"><template #change><Change :value="shown.month" /></template><template #month>{{ shown.name }}</template></i18n-t></template>
      </template>
      <template #tools>
        <RangeTabs v-model="range" />
        <PersonSelect v-model="person" :people="people" />
        <PlannedToggle />
      </template>
    </WealthHead>
    <div v-if="error" class="wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadAnalyticsData') }}</Message>
      <Button class="mt-2" :label="$t('retry')" text :disabled="loading" @click="reload" />
    </div>
    <template v-else-if="summary">
      <WideChart v-if="shown" :label="$t('netWorthTrendChart')" :months="shown.months" :values="shown.values" :today="shown.today" @open="router.push({ path: '/data-points', query: { focus: $event } })" />
      <div class="wide-field" :aria-busy="loading">
        <p v-if="!shown" class="wealth-none"><RouterLink class="wt-link-button" :to="monthLink('/monthly-update')">{{ $t('recordBalances') }}</RouterLink></p>
        <OwnList v-else-if="shown.rows.length" :title="$t('ownAndOwe')" :note="shown.since === null ? undefined : $t('changeSince') + ' ' + formatMonth(shown.months[0])" :rows="shown.rows"
          :to="row => ({ path: '/data-points', query: { category: row.id } })" />
      </div>
    </template>
    <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
  </WealthPage>
</template>
