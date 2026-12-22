import { tr } from '../i18n'
import { isActiveItem } from '../utils/household'
import { computed, ref, shallowRef, watch } from 'vue'
import { getAssets, getBudgetOverview, getPersons, getSummary } from '../api/client'
import { useDataRefresh } from '../composables/useDataRefresh'
import { budgetVersion, usePlanningMonth } from '../composables/useBudgetMonth'
import { budgetFigures } from '../utils/budgetPlan'
import type { BudgetOverview } from '../types/budget'
import type { Asset, Person, SummaryResponse } from '../types'
import { currentMonth } from '../utils/budget'
import { hasObservation } from '../utils/observations'
import { useSharedFilters } from '../composables/useSharedFilters'

export function useHousehold(showMembers: boolean) {
  const { month, selectMonth } = usePlanningMonth()
  const { range } = useSharedFilters()
  const { dataPointsVersion, referenceDataVersion } = useDataRefresh()
  const summary = shallowRef<SummaryResponse>()
  const overview = shallowRef<BudgetOverview>()
  const plan = computed(() => overview.value?.month.month === month.value ? overview.value.month : undefined)
  const history = computed(() => plan.value ? overview.value!.history : [])
  const persons = shallowRef<Person[]>([])
  const assets = shallowRef<Asset[]>([])
  const wealthError = ref('')
  const budgetError = ref('')
  const familyError = ref('')
  const retry = ref(0)
  const today = currentMonth() + '-' + String(new Date().getDate()).padStart(2, '0')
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
  if (showMembers) watch([retry, referenceDataVersion], async (_, __, invalidate) => {
    let valid = true
    invalidate(() => { valid = false })
    familyError.value = ''
    try {
      const [people, items] = await Promise.all([getPersons(), getAssets()])
      if (valid) {
        persons.value = people
        assets.value = items
      }
    } catch {
      if (valid) familyError.value = tr('couldNotLoadHouseholdMembers')
    }
  }, { immediate: true })
  const errors = computed(() => [wealthError.value, budgetError.value, familyError.value].filter(Boolean))
  const people = computed(() => persons.value.map(person => ({
    ...person, items: assets.value.filter(item => item.person_id === person.id && isActiveItem(item, currentMonth())).length,
  })).sort((a,b) => b.items - a.items))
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
    const rows = [...plan.value.occurrences, ...overview.value.following]
    const from = month.value === currentMonth() ? today : month.value + '-01'
    return rows.filter(r => r.date && r.date >= from).slice(0,6)
  })
  const figures = computed(() => plan.value && budgetFigures(plan.value))
  const income = computed(() => figures.value?.income ?? 0)
  const costs = computed(() => figures.value?.costs ?? 0)
  const aside = computed(() => figures.value?.pockets ?? 0)
  const left = computed(() => figures.value?.left ?? 0)
  const slices = computed(() => [
    { label: tr('costs'), value: costs.value, color: 'var(--chart-out)' },
    { label: tr('pockets'), value: aside.value, color: 'var(--chart-fund)' },
    { label: left.value < 0 ? tr('overBudget') : tr('toAllocate'), value: left.value, color: left.value < 0 ? 'var(--wt-danger)' : 'var(--chart-rest)' },
  ])
  const categories = computed(() => (history.value[history.value.length - 1]?.categories ?? [])
    .map(row => ({ label: row.category, amount: row.amount_cents, icon: row.icon }))
    .sort((a, b) => b.amount - a.amount))
  return { month, selectMonth, range, summary, plan, history, points, wealth, change, coverage, period, people, payments,
    income, costs, aside, left, slices, categories, errors, refresh }
}
