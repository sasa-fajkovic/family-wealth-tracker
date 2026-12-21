import { ref } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { currentMonth, isMonth } from '../utils/budget'

const selection = ref('')

export function rememberMonth(value: unknown) {
  if (isMonth(value)) selection.value = value
}

export function householdMonth(value: unknown) {
  return isMonth(value) ? value : selection.value || currentMonth()
}

export function useMonthLink(keepMonth = true) {
  const route = useRoute()
  const router = useRouter()
  return (to: RouteLocationRaw): RouteLocationRaw => {
    if (!keepMonth) return to
    const { path, query, hash } = router.resolve(to)
    return { path, query: { month: householdMonth(route.query.month), ...query }, hash }
  }
}
