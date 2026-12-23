<script setup lang="ts">
import { tr } from '../../i18n'
import { computed } from 'vue'
import { ChevronRight } from '@lucide/vue'
import type { Category, ProjectionComparison, ProjectionsResponse } from '../../types'
import { rateFmt } from '../../utils/formatters'
import { owed } from '../../utils/debts'
import { formatMonth } from '../../utils/format'
import { amount } from './model'
import { useMonthLink } from '../month'

const monthLink = useMonthLink()

const props = defineProps<{
  data: ProjectionsResponse
  categories: Category[]
  assets: ProjectionComparison['assets']
  hidden: Set<string>
  multiplier: number
}>()
const rows = computed(() => {
  const { historical, projection } = props.data
  const recorded = new Map(historical.asset_breakdown.map(a => [a.asset_id, a]))
  const metadata = new Map(projection.asset_metadata?.map(m => [m.asset_id, m]))
  return props.categories.filter(c => c.type !== 'cash-inflow').map(c => {
    const assets = props.assets.filter(a => a.category_id === c.id && (!a.closed_at || a.closed_at >= projection.asOf)).map(a => {
      const row = recorded.get(a.id)
      const meta = metadata.get(a.id)
      const start = meta?.projection_start_month
      const now = meta?.effective_include_in_current_wealth ?? a.include_in_current_wealth ?? c.include_in_current_wealth ?? true
      const projected = meta?.effective_include_in_projections ?? a.include_in_projections ?? c.include_in_projections ?? true
      const forecast = !projected ? tr('excluded') : a.closed_at === projection.asOf ? tr('closed') : !start ? tr('noStartingBalance') : tr('from') + ' ' + formatMonth(start, 'short')
      return {
        ...a, forecast,
        growth: a.expected_end && a.expected_end > projection.asOf ? tr('until', { month: formatMonth(a.expected_end, 'short') })
          : rateFmt.format((a.projected_yearly_growth ?? c.projected_yearly_growth) * props.multiplier) + ' ' + tr(a.projected_yearly_growth === null ? 'inheritedRate' : 'customRate'),
        current: !now ? tr('excluded') : !row || row.observation_status === 'missing' ? tr('noEntry') : amount(c.type === 'liability' ? owed(row.value) : row.value),
      }
    })
    return { ...c, assets }
  }).filter(c => c.assets.length)
})
</script>

<template>
  <details class="fc-card fc-assumptions">
    <summary class="fc-title"><ChevronRight />{{ $t('howThisWorks') }}</summary>
    <p>{{ $t('projectionBasis', { month: formatMonth(data.projection.asOf) }) }}</p>
    <p>{{ $t('debtsFallToZero') }}</p>
    <p>{{ $t('budgetAllocationsDonTAutomaticallyIncreaseBalancesUse') }} <RouterLink class="fc-link" :to="monthLink({ path: '/projections', query: { view: 'planning' } })">{{ $t('whatIf') }}</RouterLink> {{ $t('toTryChangingIncomeSpendingOrInvestments') }}</p>
    <details v-for="category in rows" :key="category.id">
      <summary><ChevronRight /><i class="fc-dot" :style="{ background: category.color }" />{{ category.name }}
        <small>{{ hidden.has(category.id) ? $t('hidden') : rateFmt.format(category.projected_yearly_growth * multiplier) + ' ' + $t('perYear') }}</small>
      </summary>
      <div v-for="row in category.assets" :key="row.id" class="fc-assumption">
        <strong>{{ row.name }}</strong>
        <span>{{ $t('today') }} {{ row.current }}</span>
        <span>{{ $t('forecast') }} {{ row.forecast }}</span>
        <span>{{ row.growth }}</span>
      </div>
    </details>
  </details>
</template>

<style scoped>
.fc-assumptions { margin-top: var(--panel-gap); font-size: .85rem; }
.fc-assumptions p { color: var(--wt-text-muted); margin: .65rem 0 .9rem; }
.fc-assumptions summary { list-style: none; display: flex; gap: .55rem; align-items: center; cursor: pointer; font-weight: 600; }
.fc-assumptions summary::-webkit-details-marker { display: none; }
.fc-assumptions summary:hover { color: var(--wt-action); }
.fc-assumptions[open] > summary svg, details[open] > summary svg { transform: rotate(90deg); }
.fc-assumptions svg { flex: none; }
.fc-assumptions details { border-top: 1px solid var(--wt-surface-border); }
.fc-assumptions details summary { padding-block: .8rem; }
.fc-assumptions small { color: var(--wt-text-muted); margin-left: auto; font-size: .8rem; flex: none; }
.fc-assumption { display: grid; grid-template-columns: 1.3fr 1fr 1fr .75fr; gap: .75rem; color: var(--wt-text-muted); padding: .5rem 1.4rem; }
.fc-assumption strong { font-weight: 600; color: var(--wt-text); }
@media (max-width: 760px) {
  .fc-assumption { grid-template-columns: 1fr 1fr; gap: .25rem; padding: .65rem; }
  .fc-assumption strong, .fc-assumption span:last-child { grid-column: 1/-1; }
}
</style>
