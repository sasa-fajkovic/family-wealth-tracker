<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { computed, inject, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Archive, ArchiveRestore, Banknote, CreditCard, Pencil, Plus, Trash2 } from '@lucide/vue'
import Select from 'primevue/select'
import Button from 'primevue/button'
import { isActiveItem } from '../utils/household'
import { owed } from '../utils/debts'
import { itemColor } from '../utils/itemColor'
import { inventoryKey } from './inventory'
import type { Category, Asset, Person } from '../types'
import { properties } from '../../../server/src/shared/itemRoles'
import AmountDialog from './history/AmountDialog.vue'
import FilterBar from './FilterBar.vue'
import BalanceTrace from './BalanceTrace.vue'
import { formatEur, formatMonth } from '../utils/format'
import Glyph from './Glyph.vue'

type Entry = Asset & { categoryName: string; personName: string }
const props = defineProps<{ rows: Entry[]; kind: Exclude<Category['type'], 'expense'>; people: Person[]; categories: Category[]; archiving: boolean }>()
defineEmits<{ create: []; edit: [item: Entry]; remove: [item: Entry]; archive: [item: Entry] }>()
const { balances, reading, month, categories: allTypes, items } = inject(inventoryKey)!
const homes = computed(() => new Map(properties(allTypes.value, items.value).map(item => [item.id, item])))
const route = useRoute()
const search = ref('')
const person = ref<string | null>('')
const category = ref<string | null>('')
const sort = ref('name')
const applied = computed(() => [person.value, category.value].filter(Boolean).length)
const type = computed(() => props.kind === 'cash-inflow' ? 'income' : props.kind)
const noun = computed(() => ({ asset: tr('assetNoun'), liability: tr('debtNoun'), income: tr('incomeSource') })[type.value])
const sorting = [
  { label: tr('nameAZ'), value: 'name' },
  { label: tr('byPerson'), value: 'person' },
  { label: tr('byCategory'), value: 'category' },
  { label: tr('largestFirst'), value: 'amount' },
  { label: tr('missingFirst'), value: 'missing' },
]

watch([() => route.query.person, () => route.query.category], ([owner,group]) => {
  person.value = props.people.find(p => p.id === owner)?.id ?? ''
  category.value = props.categories.find(c => c.id === group)?.id ?? ''
}, { immediate: true })
watch(() => props.categories, cats => {
  if (!cats.some(c => c.id === category.value)) category.value = ''
})
watch(() => props.people, people => {
  if (!people.some(p => p.id === person.value)) person.value = ''
})
function clear() {
  search.value = ''
  person.value = ''
  category.value = ''
}

const categoryById = computed(() => new Map(props.categories.map(c => [c.id, c])))
function detail(item: Entry) {
  const point = balances.value.get(item.id)
  const latest = point?.value == null ? point?.previous : { value: point.value, year_month: month.value }
  const active = isActiveItem(item, month.value)
  const group = categoryById.value.get(item.category_id)
  const recorded = point?.value != null
  const trace = { months: [], values: [], ...point?.span, planned: point?.planned }
  return { item, latest, active, recorded, color: group?.color, tint: itemColor(item, group), icon: item.icon ?? group?.icon, trace }
}
const visible = computed(() => {
  const term = search.value.toLowerCase().trim()
  return props.rows.filter(row =>
    (!category.value || category.value === row.category_id) && (!person.value || person.value === row.person_id) &&
    (!term || [row.name, row.categoryName, row.personName, row.notes].some(text => text?.toLowerCase().includes(term))),
  ).map(detail).sort((a,b) => {
    const active = +b.active - +a.active
    const name = a.item.name.localeCompare(b.item.name)
    if (sort.value === 'person') return a.item.personName.localeCompare(b.item.personName) || name
    if (sort.value === 'category') return a.item.categoryName.localeCompare(b.item.categoryName) || name
    if (sort.value === 'amount') return Math.abs(b.latest?.value ?? 0) - Math.abs(a.latest?.value ?? 0) || name
    if (sort.value === 'missing') return active || +a.recorded - +b.recorded || name
    return active || name
  })
})
const editor = ref<ReturnType<typeof detail>>()
const debtGroups = computed(() => type.value === 'liability')
const sections = computed(() => {
  if (type.value === 'income' && visible.value.some(row => !row.active)) {
    return [
      { title: tr('activeIncomeSources'), closed: false, items: visible.value.filter(row => row.active) },
      { title: tr('closedIncomeSources'), closed: true, items: visible.value.filter(row => !row.active && !row.item.archived) },
      { title: tr('archivedIncomeSources'), closed: true, items: visible.value.filter(row => row.item.archived) },
    ].filter(group => group.items.length)
  }
  if (!debtGroups.value) return [{ title: '', closed: false, items: visible.value }]
  return [
    { title: tr('activeDebts'), closed: false, items: visible.value.filter(row => row.active) },
    { title: tr('closedDebts'), closed: true, items: visible.value.filter(row => !row.active) },
  ].filter(group => group.items.length)
})
function amountCell({ item, active }: ReturnType<typeof detail>) {
  const label = tr('updateAmountFor') + ' ' + item.name
  if (type.value === 'income') {
    return active
      ? { is: ActionLink, props: { to: { path: '/budget', query: { month: month.value, item: 'income:' + item.id } }, 'aria-label': label } }
      : { is: 'div', props: {} }
  }
  return { is: 'button', props: { type: 'button', disabled: reading.value || !active, 'aria-label': label } }
}
</script>

<template>
  <div class="inventory" :class="{ 'inventory-income': type === 'income' }">
    <FilterBar v-if="rows.length" v-model="search" :label="$t('findAnItem')" :placeholder="$t('findAnItem')" :applied="applied" @reset="clear">
      <Select v-model="person" :options="people" option-label="name" option-value="id" :placeholder="$t('allPeople')" :aria-label="$t('filterByPerson')" show-clear />
      <Select v-model="category" :options="categories" option-label="name" option-value="id" :placeholder="$t('allCategories')" :aria-label="$t('filterByCategory')" show-clear />
      <Select v-model="sort" :options="sorting" option-label="label" option-value="value" :aria-label="$t('sortItems')" />
    </FilterBar>
    <div v-if="!visible.length" class="wt-card inventory-empty">
      <Glyph :type="type" name="" />
      <h2>{{ rows.length ? $t('noMatches') : $t(({ asset: 'firstAsset', liability: 'firstDebt', income: 'firstIncomeSource' })[type]) }}</h2>
      <Button v-if="rows.length" :label="$t('showAllItems')" outlined @click="clear" />
      <Button v-else :label="$t(({ asset: 'createAsset', liability: 'createDebt', income: 'addIncomeSource' })[type])" icon="pi pi-plus" @click="$emit('create')" />
    </div>
    <template v-else v-for="group of sections" :key="group.title">
      <h2 v-if="group.title" class="inventory-heading" :class="{ 'is-closed': group.closed }">
        <Archive v-if="group.closed" aria-hidden="true" /><Banknote v-else-if="type === 'income'" aria-hidden="true" /><CreditCard v-else aria-hidden="true" />
        {{ group.title }} <span>{{ group.items.length }}</span>
      </h2>
      <section class="inventory-list" :class="{ 'is-closed': group.closed }" :aria-label="group.title || $t('itemListTitle', { noun })">
        <header class="inventory-head">
          <span>{{ $t('item') }}</span><span>{{ $t('owner') }}</span><span>{{ $t('category') }}</span>
          <span class="inventory-chart">{{ $t('recordedPeriod') }}</span>
          <span class="inventory-value">{{ $t('lastRecorded') }}</span><span></span>
        </header>
        <article v-for="(row, index) in group.items" :key="row.item.id" class="inventory-item"
          :style="{ '--tint': row.tint }">
          <RouterLink class="inventory-name" :to="{ path: '/data-points', query: { asset: row.item.id } }" :aria-label="row.item.name">
            <Glyph :type="type" :icon="row.icon" :color="row.color" :item-color="row.item.icon_color" :index="index" :name="row.item.name + ' ' + row.item.categoryName" />
            <span><b>{{ row.item.name }}</b><small v-if="row.item.archived">{{ $t('archived') }}</small><small v-else-if="row.item.closed_at">{{ row.active ? $t('closesAfter') + ' ' : $t('closed') + ' ' }}{{ formatMonth(row.item.closed_at, 'short') }}</small>
              <small v-else-if="row.item.property_id">{{ homes.get(row.item.property_id)?.name }}</small>
              <small v-else-if="row.item.notes" :title="row.item.notes">{{ row.item.notes }}</small></span>
          </RouterLink>
          <span class="inventory-owner">{{ row.item.personName }}</span>
          <span class="inventory-group"><i :style="{ background: row.tint }"></i>{{ row.item.categoryName }}</span>
          <div class="inventory-chart">
            <BalanceTrace :name="row.item.name" :color="row.tint" v-bind="row.trace" :debt="debtGroups" :income="type === 'income'" :end="row.active ? row.item.expected_end : undefined" />
          </div>
          <component :is="amountCell(row).is" v-bind="amountCell(row).props" class="inventory-value" @click="type !== 'income' && row.active && (editor = row)">
            <b v-if="reading && !row.latest">—</b>
            <b v-else-if="row.latest">{{ formatEur(debtGroups ? owed(row.latest.value) : row.latest.value) }}</b>
            <b v-else-if="row.active" class="inventory-add"><Plus />{{ $t('addAmount') }}</b><b v-else>—</b>
            <small v-if="row.latest">{{ formatMonth(row.latest.year_month, 'short') + (row.active && !row.recorded ? ' ' + $t('update') : '') }}</small>
          </component>
          <div class="inventory-actions">
            <button type="button" class="edit" :aria-label="$t('edit') + ' ' + noun + ' ' + row.item.name" @click="$emit('edit', row.item)"><Pencil /><span>{{ $t('edit') }}</span></button>
            <button v-if="type === 'income'" type="button" class="inventory-archive" :disabled="archiving || reading"
              :title="row.item.archived ? $t('allowNewEntriesSetUpFutureIncomeSeparately') : $t('keepHistoryAndStopBudgetingThisIncomeAfter')"
              :aria-label="(row.item.archived ? $t('restore') + ' ' : $t('archive') + ' ') + row.item.name" @click="$emit('archive', row.item)">
              <ArchiveRestore v-if="row.item.archived" /><Archive v-else /><span>{{ row.item.archived ? $t('restore') : $t('archive') }}</span>
            </button>
            <button type="button" :title="$t('deleteLabel')" class="remove" :aria-label="$t('deleteLabel') + ' ' + noun + ' ' + row.item.name" @click="$emit('remove', row.item)"><Trash2 /></button>
          </div>
        </article>
      </section>
    </template>
    <AmountDialog v-if="editor" :item="editor.item" :month="month" :debt="debtGroups" :value="editor.recorded ? editor.latest!.value : null" :earlier="balances.get(editor.item.id)?.previous" @close="editor = undefined">
      <RouterLink class="earlier-month" :to="{ path: '/monthly-update', query: { month, asset: editor.item.id } }">{{ $t('otherMonths') }}</RouterLink>
    </AmountDialog>
  </div>
</template>
