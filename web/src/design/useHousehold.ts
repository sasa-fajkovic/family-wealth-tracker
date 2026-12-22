import { tr } from '../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { getBudgetOverview, getSummary } from '../api/client'
import { useDataRefresh } from '../composables/useDataRefresh'
import { budgetVersion, usePlanningMonth } from '../composables/useBudgetMonth'
import type { BudgetMonth, BudgetOverview, UpcomingRow } from '../types/budget'
import type { SummaryResponse } from '../types'
import { currentMonth, today } from '../utils/budget'
import { hasObservation } from '../utils/observations'
import { useSharedFilters } from '../composables/useSharedFilters'

function datedRows({ income, costs, wealth, expected = [] }: BudgetMonth) {
  const rows = [
    ...income.map(row => ({ id: row.asset_id, kind: 'income' as const, label: row.name, detail: row.owner, date: row.date, amount_cents: row.amount_cents })),
    ...costs.map(row => ({ id: row.id, kind: 'cost' as const, label: row.name, detail: row.category, date: row.date, amount_cents: row.amount_cents })),
    ...wealth.map(row => ({ id: row.asset_id, kind: 'wealth' as const, label: row.name, detail: row.owner, date: row.date, amount_cents: row.amount_cents })),
    ...expected.map(({ item_id, kind, label, detail, date, amount_cents }) => ({ id: item_id, kind, label, detail, date, amount_cents })),
  ]
  return rows.flatMap(({ date, id, ...row }): UpcomingRow[] => date ? [{ ...row, date, id: `${row.kind}:${id}` }] : [])
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function useHousehold() {
  const { month, selectMonth } = usePlanningMonth()
  const { range } = useSharedFilters()
  const { dataPointsVersion, referenceDataVersion } = useDataRefresh()
  const summary = shallowRef<SummaryResponse>()
  const overview = shallowRef<BudgetOverview>()
  const plan = computed(() => overview.value?.month.month === month.value ? overview.value.month : undefined)
  const wealthError = ref('')
  const budgetError = ref('')
  const retry = ref(0)
  const refresh = () => { retry.value++ }
  watch([month, retry, budgetVersion], async ([when], _, invalidate) => {
    let valid = true
    invalidate(() => { valid = false })
    budgetError.value = ''
    try {
      const result = await getBudgetOverview(when)
      if (!valid) return
      if (result.month.month !== when) throw new Error(tr('unexpectedMonth'))
      overview.value = result
    } catch {
      if (!valid) return
      overview.value = undefined
      budgetError.value = tr('couldNotLoadTheBudget')
    }
  }, { immediate: true })
  const pastMonth = computed(() => month.value < currentMonth() ? month.value : undefined)
  watch([range, pastMonth, retry, dataPointsVersion, referenceDataVersion], async ([period, asOf], old, invalidate) => {
    let valid = true
    invalidate(() => { valid = false })
    wealthError.value = ''
    if (asOf !== old[1]) summary.value = undefined
    try {
      const result = await getSummary({ range: period, asOf })
      if (valid) summary.value = result
    } catch {
      if (valid) {
        wealthError.value = tr('couldNotLoadWealthHistory')
        summary.value = undefined
      }
    }
  }, { immediate: true })
  const errors = computed(() => [wealthError.value, budgetError.value].filter(Boolean))
  const points = computed(() => {
    const data = summary.value
    if (!data) return []
    const all = data.months.map((month,i) => ({ month, value: hasObservation(data,i) ? data.totals[i] : null }))
    const start = all.findIndex(point => point.value !== null)
    return start === -1 ? [] : all.slice(start)
  })
  const wealth = computed(() => points.value[points.value.length - 1]?.value)
  const change = computed(() => wealth.value != null && points.value[points.value.length - 2]?.value != null ? summary.value?.monthly_delta_abs : null)
  const coverage = computed(() => summary.value?.monthly_coverage)
  const period = computed(() => summary.value?.current_month ?? currentMonth())
  const payments = computed(() => {
    if (!plan.value || !overview.value) return []
    const from = month.value === currentMonth() ? today() : month.value + '-01'
    return [...datedRows(plan.value), ...overview.value.following].filter(row => row.date >= from && row.amount_cents)
  })
  const categories = computed(() => {
    const { history } = overview.value ?? {}
    return plan.value ? history?.find(row => row.month === month.value)?.categories ?? [] : []
  })
  return { month, selectMonth, summary, plan, points, wealth, change, coverage, period, payments, categories, errors, refresh }
}
