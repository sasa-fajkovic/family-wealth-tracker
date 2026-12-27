<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { useMonthLink } from '../composables/chosenMonth'
import { spans, useSharedFilters } from '../composables/useSharedFilters'
import { useWealth } from '../composables/useWealth'
import { difference } from '../design/projections/model'
import Change from '../design/wealth/Change.vue'
import ChartTop from '../design/wealth/ChartTop.vue'
import PersonSelect from '../design/wealth/PersonSelect.vue'
import RangeTabs from '../design/wealth/RangeTabs.vue'
import { firstMonth, lineOf, recordedTimeline, rowsAt } from '../design/wealth/timeline'
import WealthFigure from '../design/wealth/WealthFigure.vue'
import WealthPage from '../design/wealth/WealthPage.vue'
import WealthRows from '../design/wealth/WealthRows.vue'
import WideChart from '../design/wealth/WideChart.vue'
import { formatEur, formatMonth, monthLabel } from '../utils/format'

const monthLink = useMonthLink()
const router = useRouter()
const { person, people, peopleError, peopleLoading, loadPeople, summary, loading, error, reload } = useWealth()
const { range } = useSharedFilters()
const missing = computed(() => {
  const { observed = 0, total = 0 } = summary.value?.monthly_coverage ?? {}
  return observed < total ? { observed, total } : undefined
})

const shown = computed(() => {
  if (!summary.value?.months.length) return
  const timeline = recordedTimeline(summary.value)
  const { values } = lineOf(timeline)
  const { today } = timeline
  if (values[today] === null) return
  const start = Math.max(firstMonth(values), today - spans[range.value])
  return {
    chart: { months: timeline.months.slice(start), values: values.slice(start), today: today - start, marked: today - start },
    now: values[today],
    since: today > start ? difference(values[today], values[start]) : null,
    month: today - start > 1 ? difference(values[today], values[today - 1]) || null : null,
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
    <ChartTop :charted="!!shown && !error">
      <template #figures>
        <WealthFigure :label="$t('netWorthLabel')" :amount="formatEur(shown?.now ?? null)">
          <template v-if="shown">
            <i18n-t v-if="shown.since !== null" keypath="changeSinceMonth" scope="global"><template #change><Change :value="shown.since" /></template><template #month>{{ formatMonth(shown.chart.months[0]) }}</template></i18n-t>
            <template v-if="shown.month !== null"> · <i18n-t keypath="changeInMonth" scope="global"><template #change><Change :value="shown.month" /></template><template #month>{{ shown.name }}</template></i18n-t></template>
            <template v-if="missing"> · <RouterLink class="wealth-missing" :to="{ path: '/monthly-update', query: { month: summary!.current_month, person: person ?? undefined, missing: '1' } }">{{ missing.observed }} {{ $t('of') }} {{ missing.total }} {{ $t('recordedEnterMissing') }}</RouterLink></template>
          </template>
        </WealthFigure>
      </template>
      <template #tools>
        <RangeTabs v-model="range" :spans="spans" />
        <PersonSelect v-model="person" :people="people" />
      </template>
      <template #default="{ covers }">
        <WideChart v-if="shown && !error" :label="$t('netWorthTrendChart')" v-bind="shown.chart" :covers="covers" joined @open="router.push({ path: '/data-points', query: { focus: $event } })" />
      </template>
    </ChartTop>
    <div v-if="error" class="wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadAnalyticsData') }}</Message>
      <Button class="mt-2" :label="$t('retry')" text :disabled="loading" @click="reload" />
    </div>
    <div v-else-if="summary" class="wide-field" :aria-busy="loading">
      <p v-if="!shown" class="wealth-none"><RouterLink class="wt-link-button" :to="monthLink('/monthly-update')">{{ $t('recordBalances') }}</RouterLink></p>
      <WealthRows v-else-if="shown.rows.length" :title="$t('ownAndOwe')" :note="shown.since === null ? undefined : $t('changeSince') + ' ' + formatMonth(shown.chart.months[0])" :rows="shown.rows" :people="people" />
    </div>
    <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
  </WealthPage>
</template>
