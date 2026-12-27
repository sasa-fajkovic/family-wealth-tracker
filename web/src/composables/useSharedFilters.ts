import { ref, watch, type Ref } from 'vue'

export const spans = { '1y': 12, '3y': 36, '5y': 60, max: Infinity }
export const moneySpans = { '6m': 6, ...spans }
type Span = keyof typeof spans
const replaced: Record<string, Span> = { ytd: '1y', '6m': '1y', '2y': '3y', '10y': 'max' }

function remembered<Key extends string>(name: string, known: Record<Key, number>, usual: (stored: string) => Key) {
  const stored = localStorage.getItem(name) ?? ''
  const chosen = ref(stored in known ? stored : usual(stored)) as Ref<Key>
  watch(chosen, value => localStorage.setItem(name, value))
  return chosen
}

const range = remembered('wealthtrack-range', spans, stored => replaced[stored] ?? '1y')
const moneyRange = remembered('wealthtrack-insights-range', moneySpans, () => 'max')
const person = ref<string | null>(localStorage.getItem('wealthtrack-person') || null)
watch(person, value => value ? localStorage.setItem('wealthtrack-person', value) : localStorage.removeItem('wealthtrack-person'))
export function useSharedFilters() { return { range, moneyRange, person } }
