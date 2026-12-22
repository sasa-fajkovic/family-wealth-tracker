<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { useMonthLink } from './month'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Check, CheckCheck, Copy, History, Plus, Undo2, X } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import SectionTabs from '../components/ui/SectionTabs.vue'
import MonthPicker from '../components/ui/MonthPicker.vue'
import { amountText, formatEur, formatMonth } from '../utils/format'
import type { BalanceMonth, Person } from '../types'
import type { MonthlyRow, SaveSummary } from './balances'
import Glyph from './Glyph.vue'
import BalanceTrace from './BalanceTrace.vue'
import FilterBar from './FilterBar.vue'

const monthLink = useMonthLink()
const props = defineProps<{
  people: Person[]
  categories: BalanceMonth['categories']
  assetName?: string
  historyMonths: string[]
  rows: MonthlyRow[]
  month: string
  planned: boolean
  error: string | null
  summary: SaveSummary | null
  filtered: boolean
  copyCount: number
  changes: number
  hasBigChange: (row: MonthlyRow) => boolean
  busy: boolean
  saving: boolean
  failed: boolean
}>()
const emit = defineEmits<{
  clear: []
  month: [month: string]
  copy: []
  save: []
  retry: []
  input: [row: MonthlyRow, text: string]
}>()
const person = defineModel<string | null>('person', { required: true })
const category = defineModel<string | null>('category', { required: true })
const kind = defineModel<MonthlyRow['categoryType'] | null>('kind', { required: true })
const asset = defineModel<string>('asset', { required: true })
const missing = defineModel<boolean>('missing', { required: true })
const search = defineModel<string>('search', { required: true })
const applied = computed(() => [person.value, category.value, null].filter(Boolean).length)
const options: { value: MonthlyRow['categoryType']; label: string }[] = [
  { value: 'asset', label: tr('assets') },
  { value: 'liability', label: tr('debts') },
  { value: 'cash-inflow', label: tr('income') },
]
const colors = computed(() => new Map(props.categories.map(c => [c.id, c.color])))
const groupBy = ref<'categoryType'|'personName'|'categoryName'|'none'>('categoryType')
const groupOptions = [{ label: tr('byPerson'), value: 'personName' }, { label: tr('byCategory'), value: 'categoryName' }, { label: tr('byType'), value: 'categoryType' }, { label: tr('oneList'), value: 'none' }]
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const groups = computed(() => {
  const result = new Map<string, MonthlyRow[]>()
  const by = groupBy.value
  for (const row of props.rows) {
    const id = by === 'none' ? 'all' : by === 'categoryName' ? row.categoryId : by === 'personName' ? row.personId : row.categoryType
    const group = result.get(id) ?? []
    group.push(row)
    result.set(id, group)
  }
  const sorted = Array.from(result, ([id, rows]) => {
    const type = rows[0].categoryType
    const name = by === 'none' ? tr('allItems') : by === 'categoryType' ? options.find(o => o.value === type)!.label : rows[0][by]
    if (by === 'categoryType') rows.sort((a, b) => order.compare(a.categoryName,b.categoryName))
    const tone = type === 'asset' ? 'main' : type === 'liability' ? 'out' : 'in'
    const color = by === 'categoryName' ? colors.value.get(rows[0].categoryId)
      : by === 'categoryType' ? 'var(--chart-' + tone + ')' : 'var(--chart-fund)'
    const entries = rows.filter(filled)
    const total = entries.length && (by === 'categoryName' || by === 'categoryType')
      ? entries.reduce((sum, row) => sum + Math.round((row.inputValue ?? 0) * 100), 0) / 100 : null
    return { id, name, rows, type, filled: entries.length, color, total }
  })
  if ((by === 'categoryType' || by === 'categoryName')) {
    const rank = (kind: MonthlyRow['categoryType']) => options.findIndex(item => item.value === kind)
    sorted.sort((a,b) => rank(a.type) - rank(b.type) || order.compare(a.name, b.name))
  }
  return sorted
})
const filled = (row: MonthlyRow) => row.inputValue !== null && Number.isFinite(row.inputValue)
const currencyText = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 16 })
function displayBalance(row: MonthlyRow) {
  return row.inputValue !== null && Number.isFinite(row.inputValue) ? currencyText.format(row.inputValue) : ''
}
const hiddenChanges = computed(() => props.changes - props.rows.filter(row => row.inputValue !== row.existingValue).length)
const recorded = computed(() => props.rows.filter(row => row.existingValue !== null).length)
const ready = computed(() => props.rows.filter(filled).length)
const canSave = computed(() => !!props.changes && !props.failed && !props.busy && !props.saving)
const addPath = computed(() => {
  const type = kind.value ?? props.categories.find(cat => cat.id === category.value)?.type
  const view = type === 'liability' ? 'debts' : type === 'cash-inflow' ? 'income' : 'assets'
  return { path: '/admin', query: { view, month: props.month, add: '1', category: category.value || undefined, person: person.value || undefined } }
})
function keys(event: KeyboardEvent) {
  if (event.isComposing || document.querySelector('.p-dialog-mask')) return
  if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    if (canSave.value) emit('save')
  }
}
function next(event: KeyboardEvent) {
  if (event.isComposing || !(event.target instanceof HTMLInputElement)) return
  if (!['ArrowDown', 'ArrowUp', tr('enter')].includes(event.key)) return
  event.preventDefault()
  const cells = Array.from(document.querySelectorAll<HTMLInputElement>('.entry-cell input:enabled'))
  const next = cells[cells.indexOf(event.target) + (event.shiftKey || event.key === 'ArrowUp' ? -1 : 1)]
  if (next) {
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest' })
  }
  else if (event.key === 'Enter') event.target.blur()
}
onMounted(() => window.addEventListener('keydown', keys))
onUnmounted(() => window.removeEventListener('keydown', keys))
</script>

<template>
  <div class="entry-book">
    <header class="house-title">
      <div>
        <h1 class="wt-page-title">{{ $t('balances') }}</h1>
        <p v-if="planned">{{ planned ? $t('futureAmountsArePlansTheyWonTChange') : $t('tapAPreviousAmountToReuseIt') }}</p>
      </div>
      <SectionTabs />
      <ActionLink class="wt-link-button wt-link-button-secondary" :to="addPath"><Plus />{{ $t('addItem') }}</ActionLink>
      <MonthPicker :month="month" :label="$t('month')" @select="emit('month',$event)" />
    </header>
    <div class="balance-kinds" role="group" :aria-label="$t('filterByType')">
      <button type="button" :aria-pressed="!kind" @click="kind = null">{{ $t('all') }}</button>
      <button v-for="option in options" :key="option.value" type="button" :aria-pressed="kind === option.value"
        @click="kind = kind === option.value ? null : option.value">{{ option.label }}</button>
    </div>
    <FilterBar v-model="search" class="entry-tools" :label="$t('findABalance')" :placeholder="$t('findAnItem')" :applied="applied" @reset="emit('clear')">
      <Select v-model="person" :options="people" option-value="id" option-label="name" :aria-label="$t('filterByPerson')" :placeholder="$t('allPeople')" show-clear />
      <Select v-model="category" :options="categories" option-value="id" option-label="name" :aria-label="$t('filterByCategory')" :placeholder="$t('allCategories')" show-clear />
      <Select v-model="groupBy" :options="groupOptions" option-value="value" option-label="label" :aria-label="$t('groupBalances')" />
    </FilterBar>
    <div v-if="!busy && !failed && rows.length" class="entry-progress wt-card">
      <div>
        <b>{{ ready }} {{ $t('of') }} {{ rows.length }} {{ $t('filled') }}</b>
        <progress :max="rows.length || 1" :value="ready" :aria-label="$t('balancesFilled')"></progress>
        <span>{{ recorded }} {{ $t('savedLabel') }}</span>
      </div>
      <button v-if="asset" type="button" class="entry-chip" :aria-label="$t('removeItemFilterFor') + ' ' + assetName" @click="asset = ''">{{ assetName }}<X /></button>
      <label><input v-model="missing" type="checkbox" />{{ $t('missingOnly') }}</label>
      <Button :disabled="!copyCount || saving || busy || failed" outlined severity="secondary" @click="emit('copy')"><Copy />{{ $t('fillEmpty') }}{{ filtered ? ' shown' : '' }} ({{ copyCount }})</Button>
    </div>
    <Message v-if="error" severity="error">{{ error }} <button v-if="failed" @click="emit('retry')">{{ $t('retry') }}</button></Message>
    <Message v-if="summary" :severity="summary.failed ? 'warn' : 'success'" role="status">
      {{ summary.created + summary.updated }} {{ $t('savedFor') }} {{ formatMonth(month) }}<template v-if="summary.failed">. Check {{ summary.failed }} {{ $t('highlightedAmounts') }}</template>
    </Message>
    <Skeleton v-if="busy && !failed" height="9rem" />
    <div v-else-if="!rows.length && !failed" class="inventory-empty wt-card">
      <CheckCheck v-if="missing" />
      <b>{{ missing ? $t('noMissingAmountsHere') : filtered ? $t('noMatchingItemsThisMonth') : $t('noItemsToUpdateThisMonth') }}</b>
      <Button v-if="filtered" :label="$t('clearFilters')" outlined @click="emit('clear')" />
      <ActionLink v-else class="wt-link-button" :to="addPath">{{ $t('addItem') }}</ActionLink>
    </div>
    <div v-else-if="!failed" class="entry-groups">
      <section v-for="group in groups" :key="group.id" class="balance-group">
        <header :style="{ '--tint': group.color }">
          <div class="entry-group-label">
            <h2>{{ group.name }}</h2>
            <span class="entry-count">{{ group.filled }} / {{ group.rows.length }}<span class="sr-only"> {{ $t('filled') }}</span></span>
          </div>
          <span v-if="group.total !== null" class="balance-total">{{ group.filled < group.rows.length ? $t('filledLabel') : $t('total') }} <b>{{ formatEur(group.total) }}</b></span>
        </header>
        <article v-for="(row,i) in group.rows" :key="row.assetId" :class="{changed: row.inputValue !== row.existingValue, invalid:row.rowError}" class="entry-row" :style="{ '--tint': colors.get(row.categoryId) }">
          <div class="entry-item">
            <Glyph :icon="row.icon" :index="i" :color="colors.get(row.categoryId)" :item-color="row.iconColor" :name="row.assetName + ' ' + row.categoryName" :type="row.categoryType === 'cash-inflow' ? 'income' : row.categoryType" />
            <div><b>{{ row.assetName }}</b><p>{{ row.personName }}<template v-if="groupBy !== 'categoryName'"> · {{ row.categoryName }}</template></p></div>
          </div>
          <BalanceTrace :name="row.assetName" :color="colors.get(row.categoryId)" :months="historyMonths" :values="row.history" />
          <div class="entry-previous">
            <button v-if="row.prevValue !== null && row.prevMonth" type="button" :disabled="saving" :title="$t('copyPreviousAmount')" :aria-label="$t('copyPreviousAmountFor') + ' ' + row.assetName" @click="emit('input',row,amountText(row.prevValue))">
              <Copy /><span>{{ formatEur(row.prevValue) }}<small>{{ formatMonth(row.prevMonth,'short') }}</small></span>
            </button>
            <small v-else>{{ $t('noPreviousEntry') }}</small>
          </div>
          <div class="entry-cell">
            <div v-if="filled(row)" class="balance-amount" aria-hidden="true">{{ displayBalance(row) }}</div>
            <input class="wt-field" type="text" inputmode="decimal" :aria-label="row.assetName + ' amount'" :aria-invalid="!!row.rowError || Number.isNaN(row.inputValue)" :disabled="saving" :value="row.inputText" :placeholder="$t('empty')" :class="{ unfilled: !row.inputText }" autocomplete="off" @keydown="next" @focus="($event.target as HTMLInputElement).select()" @input="emit('input',row,($event.target as HTMLInputElement).value)" />
            <span>€</span>
            <small v-if="row.categoryType === 'liability'">{{ $t('savedAsADebt') }}</small>
            <small v-if="row.inputValue !== row.existingValue && hasBigChange(row)" class="entry-check">{{ $t('over10Change') }}</small>
          </div>
          <div class="entry-actions">
            <button v-if="row.inputValue !== row.existingValue" type="button" :disabled="saving" :aria-label="$t('undo') + ' ' + row.assetName" :title="$t('undoChange')" @click="emit('input',row,amountText(row.existingValue))"><Undo2 /></button>
            <Check v-else-if="row.existingValue !== null" :aria-label="$t('saved')" />
            <RouterLink :to="monthLink({path:'/data-points',query:{asset:row.assetId}})" :aria-label="$t('historyFor') + ' ' + row.assetName" :title="$t('history')"><History /></RouterLink>
          </div>
          <p v-if="row.rowError" role="alert">{{ row.rowError }}</p>
        </article>
      </section>
    </div>
    <footer v-if="changes || rows.length || summary" class="entry-save wt-card" :class="{ 'has-edits': changes }">
      <span role="status">{{ changes ? changes + (changes === 1 ? ' ' + $t('unsavedChange') : ' ' + $t('unsavedChanges')) : summary && !summary.failed ? $t('allChangesSaved') : $t('noUnsavedChanges') }}<small v-if="hiddenChanges > 0"> · {{ hiddenChanges }} {{ $t('hiddenByFilters') }}</small></span>
      <Button :disabled="!canSave" :loading="saving" :label="saving ? $t('saving') : $t('saveAll') + (changes ? ' (' + changes + ')' : '')" @click="emit('save')" />
    </footer>
  </div>
</template>
