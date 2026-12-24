import { computed, watch } from 'vue'
import { loadRouteLocation, useRouter } from 'vue-router'
import {
  getAccount, getApiKeys, getBalanceMonth, getBudgetMonth, getBudgetState, getDataPoints, getHouseholdMonth, getPersons, getPockets,
  getProjectionComparison, writes, type Answer,
} from '../api/client'
import { currentMonth } from '../utils/budget'
import { usePlanningMonth } from './useBudgetMonth'
import { firstYears } from './useForecasts'
import { homeAnswers } from './useHousehold'
import { getInsights } from './useInsights'

const pause = 300

export function usePreload() {
  const router = useRouter()
  const { month } = usePlanningMonth()
  const answers = computed((): Answer<unknown>[] => [
    ...homeAnswers(month.value),
    getBudgetMonth(month.value), getPockets(), getBudgetState(),
    getInsights('wealth'), getInsights('income'), getPersons(), getProjectionComparison(firstYears),
    getBalanceMonth(month.value), getDataPoints(), getHouseholdMonth(currentMonth()),
    getAccount(), getApiKeys(),
  ])
  function load() {
    for (const { path } of router.getRoutes()) loadRouteLocation(router.resolve(path)).catch(() => {})
    for (const answer of answers.value) if (answer.known === undefined) answer.load().catch(() => {})
  }
  let timer = 0
  watch([answers, writes], () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => router.isReady().then(load, () => {}), pause)
  }, { immediate: true })
}
