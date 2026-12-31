<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import CategoryOption from '../components/ui/CategoryOption.vue'
import { computed, inject, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Archive, ArchiveRestore, Banknote, CreditCard, Landmark, Pencil, Plus, Trash2 } from '@lucide/vue'
import Select from 'primevue/select'
import Button from 'primevue/button'
import { isActiveItem } from '../utils/household'
import { owed } from '../utils/debts'
import { itemColor } from '../utils/itemColor'
import { compareNames } from '../utils/sorting'
import { searchable } from '../utils/searchable'
import { inventoryKey } from '../composables/useInventory'
import type { Category, Asset, Person } from '../types'
import FilterBar from './FilterBar.vue'
import BalanceTrace from './BalanceTrace.vue'
import { formatEur, formatMonth } from '../utils/format'
import Glyph from './Glyph.vue'

type Kind = Exclude<Category['type'], 'expense'>
type Entry = Asset & { kind: Kind; categoryName: string; personName: string }
const props = defineProps<{ rows: Entry[]; income: boolean; people: Person[]; categories: Category[]; archiving: boolean }>()
defineEmits<{ create: [kind: Kind]; edit: [item: Entry]; remove: [item: Entry]; archive: [item: Entry] }>()
const { balances, reading, month, items } = inject(inventoryKey)!
const names = computed(() => new Map(items.value.map(({ id, name }) => [id, name])))
const route = useRoute()
const router = useRouter()
const search = ref('')
const owner = computed({
  get: () => props.people.find(({ id }) => id === route.query.person)?.id ?? null,
  set: person => filter({ person }),
})
const category = computed({
  get: () => props.categories.find(({ id }) => id === route.query.category)?.id ?? null,
  set: category => filter({ category }),
})
function filter(query: { person?: string | null; category?: string | null }) {
  const chosen = Object.fromEntries(Object.entries(query).map(([name, value]) => [name, value ?? undefined]))
  void router.replace({ query: { ...route.query, ...chosen } })
}
const sort = ref('name')
const applied = computed(() => [owner.value, category.value].filter(Boolean).length)
const nouns = { asset: tr('assetNoun'), liability: tr('debtNoun'), 'cash-inflow': tr('incomeSource') }
const sorting = [
  { label: tr('nameAZ'), value: 'name' },
  { label: tr('byPerson'), value: 'person' },
  { label: tr('byCategory'), value: 'category' },
  { label: tr('largestFirst'), value: 'amount' },
  { label: tr('missingFirst'), value: 'missing' },
]

function clear() {
  search.value = ''
  filter({ person: null, category: null })
}

const muted = 'var(--wt-text-muted)'
const categoryById = computed(() => new Map(props.categories.map(c => [c.id, c])))
function detail(item: Entry) {
  const point = balances.value.get(item.id)
  const latest = point?.value == null ? point?.previous : { value: point.value, year_month: month.value }
  const active = isActiveItem(item, month.value)
  const group = categoryById.value.get(item.category_id)
  const recorded = point?.value != null
  const trace = { months: [], values: [], ...point?.span, planned: point?.planned }
  const colors = active ? { color: group?.color, fill: item.icon_color, tint: itemColor(item, group) } : { color: muted, fill: undefined, tint: muted }
  return { item, latest, active, recorded, debt: item.kind === 'liability', ...colors, icon: item.icon ?? group?.icon, trace }
}
const visible = computed(() => {
  const term = search.value.toLowerCase().trim()
  return props.rows.filter(row =>
    (!category.value || category.value === row.category_id) && (!owner.value || owner.value === row.person_id) &&
    (!term || [row.name, row.categoryName, row.personName, row.notes].some(text => text?.toLowerCase().includes(term))),
  ).map(detail).sort((a,b) => {
    const active = +b.active - +a.active
    const name = compareNames(a.item.name, b.item.name)
    if (sort.value === 'person') return compareNames(a.item.personName, b.item.personName) || name
    if (sort.value === 'category') return compareNames(a.item.categoryName, b.item.categoryName) || name
    if (sort.value === 'amount') return Math.abs(b.latest?.value ?? 0) - Math.abs(a.latest?.value ?? 0) || name
    if (sort.value === 'missing') return active || +a.recorded - +b.recorded || name
    return active || name
  })
})
const sections = computed(() => {
  if (props.income && visible.value.some(row => !row.active)) {
    return [
      { title: tr('activeIncomeSources'), icon: Banknote, closed: false, items: visible.value.filter(row => row.active) },
      { title: tr('closedIncomeSources'), icon: Archive, closed: true, items: visible.value.filter(row => !row.active && !row.item.archived) },
      { title: tr('archivedIncomeSources'), icon: Archive, closed: true, items: visible.value.filter(row => row.item.archived) },
    ].filter(group => group.items.length)
  }
  if (props.income) return [{ title: '', icon: Banknote, closed: false, items: visible.value }]
  return [
    { title: tr('assets'), icon: Landmark, closed: false, items: visible.value.filter(row => row.active && !row.debt) },
    { title: tr('debts'), icon: CreditCard, closed: false, items: visible.value.filter(row => row.active && row.debt) },
    { title: tr('closedAssets'), icon: Archive, closed: true, items: visible.value.filter(row => !row.active && !row.debt) },
    { title: tr('closedDebts'), icon: Archive, closed: true, items: visible.value.filter(row => !row.active && row.debt) },
  ].filter(group => group.items.length)
})
const itemPage = (item: Entry) => ({ path: '/data-points', query: { asset: item.id } })
const amount = (value: number, debt: boolean) => formatEur(debt ? owed(value) : value)
function amountCell({ item, active, latest, debt }: ReturnType<typeof detail>) {
  if (!props.income) {
    const value = latest ? amount(latest.value, debt) + ', ' + formatMonth(latest.year_month, 'short') : active ? tr('addValue') : '—'
    return { is: RouterLink, props: { to: itemPage(item), 'aria-label': item.name + ', ' + value } }
  }
  return active
    ? { is: ActionLink, props: { to: { path: '/budget', query: { month: month.value, item: 'income:' + item.id } }, 'aria-label': tr('updateAmountFor') + ' ' + item.name } }
    : { is: 'div', props: {} }
}
</script>

<template>
  <div class="inventory" :class="{ 'inventory-income': income }">
    <FilterBar v-if="rows.length" v-model="search" :label="$t('findAnItem')" :placeholder="$t('findAnItem')" :applied="applied" @reset="clear">
      <Select v-model="owner" :options="people" option-label="name" option-value="id" :placeholder="$t('allPeople')" :aria-label="$t('filterByPerson')" show-clear />
      <Select v-model="category" :options="categories" v-bind="searchable(categories)" scroll-height="24rem" option-label="name" option-value="id" :placeholder="$t('allCategories')" :aria-label="$t('filterByCategory')" show-clear>
        <template #option="{ option }"><CategoryOption :name="option.name" :category="option" /></template>
      </Select>
      <Select v-model="sort" :options="sorting" option-label="label" option-value="value" :aria-label="$t('sortItems')" />
    </FilterBar>
    <div v-if="!visible.length" class="wt-card inventory-empty">
      <Glyph :type="income ? 'income' : 'asset'" name="" />
      <h2>{{ $t(rows.length ? 'noMatches' : income ? 'firstIncomeSource' : 'firstAssetOrDebt') }}</h2>
      <Button v-if="rows.length" :label="$t('showAllItems')" outlined @click="clear" />
      <Button v-else-if="income" :label="$t('addIncomeSource')" icon="pi pi-plus" @click="$emit('create', 'cash-inflow')" />
      <div v-else class="flex flex-wrap justify-center gap-2">
        <Button :label="$t('createAsset')" icon="pi pi-plus" @click="$emit('create', 'asset')" />
        <Button :label="$t('createDebt')" icon="pi pi-plus" outlined @click="$emit('create', 'liability')" />
      </div>
    </div>
    <template v-else v-for="group of sections" :key="group.title">
      <h2 v-if="group.title" class="inventory-heading" :class="{ 'is-closed': group.closed }">
        <component :is="group.icon" aria-hidden="true" />
        {{ group.title }} <span>{{ group.items.length }}</span>
      </h2>
      <section class="inventory-list" :aria-label="group.title || $t('itemListTitle', { noun: nouns['cash-inflow'] })">
        <article v-for="(row, index) in group.items" :key="row.item.id" class="inventory-item" :class="{ 'is-closed': !row.active }"
          :style="{ '--tint': row.tint }">
          <RouterLink class="inventory-name" :to="itemPage(row.item)" :aria-label="row.item.name">
            <Glyph :type="income ? 'income' : row.debt ? 'liability' : 'asset'" :icon="row.icon" :color="row.color" :item-color="row.fill" :index="index" :name="row.item.name + ' ' + row.item.categoryName" />
            <span><b>{{ row.item.name }}</b><small v-if="row.item.archived">{{ $t('archived') }}</small><small v-else-if="row.item.closed_at">{{ row.active ? $t('closesAfter') + ' ' : $t('closed') + ' ' }}{{ formatMonth(row.item.closed_at, 'short') }}</small>
              <small v-else-if="row.item.property_id">{{ names.get(row.item.property_id) }}</small>
              <small v-else-if="row.item.notes" :title="row.item.notes">{{ row.item.notes }}</small></span>
          </RouterLink>
          <span class="inventory-owner">{{ row.item.personName }}</span>
          <span class="inventory-group"><i :style="{ background: row.tint }"></i>{{ row.item.categoryName }}</span>
          <div class="inventory-chart">
            <BalanceTrace :name="row.item.name" :color="row.tint" v-bind="row.trace" :debt="row.debt" :income="income" :end="row.active ? row.item.expected_end : undefined" />
          </div>
          <component :is="amountCell(row).is" v-bind="amountCell(row).props" class="inventory-value">
            <b v-if="reading && !row.latest">—</b>
            <b v-else-if="row.latest">{{ amount(row.latest.value, row.debt) }}</b>
            <b v-else-if="row.active" class="inventory-add"><Plus />{{ $t(income ? 'addAmount' : 'addValue') }}</b><b v-else>—</b>
            <small v-if="row.latest">{{ formatMonth(row.latest.year_month, 'short') + (row.active && !row.recorded ? ' ' + $t('update') : '') }}</small>
          </component>
          <div class="inventory-actions">
            <button type="button" class="edit" :aria-label="$t('edit') + ' ' + nouns[row.item.kind] + ' ' + row.item.name" @click="$emit('edit', row.item)"><Pencil /><span>{{ $t('edit') }}</span></button>
            <button v-if="income" type="button" class="inventory-archive" :disabled="archiving || reading"
              :title="row.item.archived ? $t('allowNewEntriesSetUpFutureIncomeSeparately') : $t('keepHistoryAndStopBudgetingThisIncomeAfter')"
              :aria-label="(row.item.archived ? $t('restore') + ' ' : $t('archive') + ' ') + row.item.name" @click="$emit('archive', row.item)">
              <ArchiveRestore v-if="row.item.archived" /><Archive v-else /><span>{{ row.item.archived ? $t('restore') : $t('archive') }}</span>
            </button>
            <button type="button" :title="$t('deleteLabel')" class="remove" :aria-label="$t('deleteLabel') + ' ' + nouns[row.item.kind] + ' ' + row.item.name" @click="$emit('remove', row.item)"><Trash2 /></button>
          </div>
        </article>
      </section>
    </template>
  </div>
</template>
