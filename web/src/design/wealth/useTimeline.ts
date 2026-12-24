import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ApiError, getPersons, getProjectionComparison } from '../../api/client'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { useSharedFilters } from '../../composables/useSharedFilters'
import { tr } from '../../i18n'
import type { Person, ProjectionComparison, ProjectionScenario } from '../../types'
import { filtered, forecastTimeline } from './timeline'

const answer = shallowRef<ProjectionComparison>()
const people = shallowRef<Person[]>([])
const category = ref<string | null>(null)
const scenario = ref<ProjectionScenario>('base')

export function useTimeline() { return { category, scenario } }

export function useWholeTimeline() {
  const { person } = useSharedFilters()
  const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
  const error = ref('')
  let request = 0
  async function load() {
    const id = ++request
    error.value = ''
    try {
      const [data, persons] = await Promise.all([getProjectionComparison(10), getPersons()])
      if (id !== request) return
      answer.value = data
      people.value = persons
      if (!data.categories.some(one => one.id === category.value)) category.value = null
      if (!persons.some(one => one.id === person.value)) person.value = null
    } catch (e) {
      if (id === request) error.value = e instanceof ApiError ? e.message : tr('unableToLoadProjections')
    }
  }
  watch([referenceDataVersion, dataPointsVersion], load, { immediate: true })
  onScopeDispose(() => { request++ })

  const forecast = computed(() => {
    if (!answer.value) return
    const { historical, projection, alternatives } = answer.value
    const other = scenario.value === 'base' ? projection : alternatives[scenario.value]
    return { historical, projection: 'error' in other ? projection : other }
  })
  const whole = computed(() => forecast.value && forecastTimeline(forecast.value, answer.value!))
  const timeline = computed(() => whole.value && filtered(whole.value, { person: person.value, category: category.value }))
  return { answer, forecast, whole, timeline, people, person, category, scenario, error, load }
}
