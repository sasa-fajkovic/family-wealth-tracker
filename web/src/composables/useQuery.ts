import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useQuery() {
  const route = useRoute()
  const router = useRouter()
  return (name: string) => computed({
    get: () => route.query[name] ? String(route.query[name]) : null,
    set: value => void router.replace({ query: { ...route.query, [name]: value ?? undefined } }),
  })
}
