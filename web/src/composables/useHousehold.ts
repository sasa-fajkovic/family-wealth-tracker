import { tr } from '../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { getBudgetOverview, getSummary } from '../api/client'
import { useDataRefresh } from './useDataRefresh'
import { budgetVersion, usePlanningMonth } from './useBudgetMonth'
import { joined } from '../design/plan'
import type { BudgetMonth, BudgetOverview } from '../types/budget'
import type { SummaryResponse } from '../types'
import { currentMonth, today } from '../utils/budget'
import { hasBalance } from '../utils/wealthComparisons'

function datedRows({ expected, ...month }: BudgetMonth) {
  const rows = [month, ...expected ? [expected] : []].flatMap(({ income, costs, wealth }) => [
    ...income.map(row => ({ id: row.asset_id, kind: 'income' as const, label: row.name, detail: row.owner, date: row.date, amount_cents: row.amount_cents, payment: undefined, note: row.note })),
    ...costs.map(row => ({ id: row.id, kind: 'cost' as const, label: row.name, detail: joined(row.owner, row.category), date: row.date, amount_cents: row.amount_cents, payment: row.payment, note: row.note })),
    ...wealth.map(row => ({ id: row.asset_id, kind: 'wealth' as const, label: row.name, detail: row.owner, date: row.date, amount_cents: row.amount_cents, payment: undefined, note: row.note })),
  ])
  return rows.flatMap(({ date, id, ...row }) => date ? [{ ...row, date, id: `${row.kind}:${id}` }] : [])
    .sort((a, b) => a.date.localeCompare(b.date))
}

const pastOnly = (month: string) => month < currentMonth() ? month : undefined
const getHomeSummary = (asOf?: string) => getSummary({ range: '1y', asOf })
export const homeAnswers = (month: string) => [getBudgetOverview(month), getHomeSummary(pastOnly(month))]

export function useHousehold() {
  const { month, selectMonth } = usePlanningMonth()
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
      await getBudgetOverview(when).show(result => {
        if (!valid) return
        if (result.month.month !== when) throw new Error(tr('unexpectedMonth'))
        overview.value = result
      })
    } catch {
      if (!valid) return
      overview.value = undefined
      budgetError.value = tr('couldNotLoadTheBudget')
    }
  }, { immediate: true })
  const pastMonth = computed(() => pastOnly(month.value))
  watch([pastMonth, retry, budgetVersion, dataPointsVersion, referenceDataVersion], async ([asOf], old, invalidate) => {
    let valid = true
    invalidate(() => { valid = false })
    wealthError.value = ''
    if (asOf !== old[0]) summary.value = undefined
    try {
      await getHomeSummary(asOf).show(result => {
        if (valid) summary.value = result
      })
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
    const all = data.months.map((month,i) => ({ month, value: data.asset_series.some(row => hasBalance(row, data.months, i)) ? data.totals[i] : null }))
    const start = all.findIndex(point => point.value !== null)
    return start === -1 ? [] : all.slice(start)
  })
  const wealth = computed(() => points.value[points.value.length - 1]?.value)
  const change = computed(() => summary.value?.monthly_delta_abs)
  const coverage = computed(() => summary.value?.monthly_coverage)
  const period = computed(() => summary.value?.current_month ?? currentMonth())
  const payments = computed(() => {
    const from = month.value === currentMonth() ? today() : month.value
    return plan.value ? datedRows(plan.value).filter(row => row.date >= from && row.amount_cents) : []
  })
  const categories = computed(() => {
    const { history } = overview.value ?? {}
    return plan.value ? history?.find(row => row.month === month.value)?.categories ?? [] : []
  })
  return { month, selectMonth, summary, plan, points, wealth, change, coverage, period, payments, categories, errors, refresh }
}
