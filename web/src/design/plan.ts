import { tr } from '../i18n'
import { computed, type Ref } from 'vue'
import type { BudgetMonth, BudgetOccurrence, BudgetSection } from '../types/budget'

export interface PlanView {
  focus: string
  group: string
  query: string
}
type Category = [string, BudgetOccurrence[]]
type Group = { tone: string; name: string; rows: {id: string}[]; title: string }

export function usePlanView(view: Ref<PlanView>, income: Category[], costs: Category[], data: BudgetMonth) {
  const index: Group[] = [
    ...income.map(([name,rows]) => ({ tone: 'income', title: tr('income'), name, rows })),
    ...costs.map(([name,rows]) => ({ tone: 'costs', title: tr('costs'), name, rows })),
    { tone: 'pockets', title: tr('pockets'), name: tr('pockets'), rows: data.pockets },
  ]
  const term = computed(() => view.value.query.toLocaleLowerCase().trim())
  const match = (text: string) => text.toLocaleLowerCase().includes(term.value)
  const focus = computed(() => view.value.focus)
  const selected = computed(() => index.find(row => row.tone === focus.value && row.name === view.value.group))
  const detail = computed(() => !term.value && !!selected.value)
  const filters = [{ label: tr('all'), value: 'all' }, { label: tr('income'), value: 'income' }, { label: tr('costs'), value: 'costs' }, { label: tr('pockets'), value: 'pockets' }]
  function choose(focus: string, group = '') {
    view.value = { focus, group, query: '' }
  }
  function showGroup(tone: BudgetSection, name: string, rows: BudgetOccurrence[]) {
    if (term.value) return match(name) || rows.some(row => match(row.label))
    return !detail.value || (selected.value?.tone === tone && selected.value?.name === name)
  }
  function showSection(tone: BudgetSection, groups: Category[]) {
    if (term.value) return groups.some(([name, rows]) => showGroup(tone, name, rows))
    return focus.value === 'all' || focus.value === tone
  }
  const pockets = computed(() => data.pockets.filter(p => match(p.name)))
  const showPockets = computed(() => term.value ? pockets.value.length > 0 : ['all','pockets'].includes(focus.value))
  const noMatches = computed(() => term.value && !showPockets.value && !showSection('income', income) && !showSection('costs', costs))
  function nextCell(event: KeyboardEvent) {
    if (event.isComposing || !(event.target instanceof HTMLInputElement) || !event.target.matches('.cell input')) return
    if (![tr('enter'),'ArrowDown','ArrowUp'].includes(event.key)) return
    event.preventDefault()
    const inputs = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>('.cell input:enabled')).filter(el => el.getClientRects().length)
    const next = inputs[inputs.indexOf(event.target) + (event.key === 'ArrowUp' || event.shiftKey ? -1 : 1)]
    if (next) next.focus()
    else if (event.key === 'Enter') event.target.blur()
  }
  return { index, focus, selected, detail, term, filters, choose, match, showGroup, showSection, pockets, showPockets, noMatches, nextCell }
}
