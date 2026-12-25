import { ref, watch } from 'vue'

export const spans = { '1y': 12, '3y': 36, '5y': 60, max: Infinity }
export type Span = keyof typeof spans
const replaced: Record<string, Span> = { ytd: '1y', '6m': '1y', '2y': '3y', '10y': 'max' }

const storedRange = localStorage.getItem('wealthtrack-range') ?? ''
const range = ref<Span>(storedRange in spans ? storedRange as Span : replaced[storedRange] ?? '1y')
const person = ref<string | null>(localStorage.getItem('wealthtrack-person') || null)
watch(range, value => localStorage.setItem('wealthtrack-range', value))
watch(person, value => value ? localStorage.setItem('wealthtrack-person', value) : localStorage.removeItem('wealthtrack-person'))
export function useSharedFilters() { return { range, person } }
