<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Archive, ArchiveRestore, Banknote, CreditCard, History, Pencil, Plus, Trash2 } from '@lucide/vue'
import Select from 'primevue/select'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { isActiveItem } from '../utils/household'
import { inventoryKey, saveAmount } from './inventory'
import type { Category, Asset, Person } from '../types'
import FilterBar from './FilterBar.vue'
import BalanceTrace from './BalanceTrace.vue'
import { formatEur, formatMonth, amountText, parseAmount } from '../utils/format'
import Glyph from './Glyph.vue'

type Entry = Asset & { categoryName: string; personName: string }
const props = defineProps<{ rows: Entry[]; kind: Category['type']; people: Person[]; categories: Category[]; archiving: boolean }>()
defineEmits<{ create: []; edit: [item: Entry]; remove: [item: Entry]; archive: [item: Entry] }>()
const { balances, reading, month, months } = inject(inventoryKey)!
const route = useRoute()
const search = ref('')
const person = ref<string | null>('')
const category = ref<string | null>('')
const sort = ref('name')
const applied = computed(() => [person.value, category.value].filter(Boolean).length)
const type = computed(() => props.kind === 'cash-inflow' ? 'income' : props.kind)
const noun = computed(() => ({ asset: 'asset', liability: 'debt', income: 'income source' })[type.value])
const sorting = [
  { label: 'Name A–Z', value: 'name' },
  { label: 'By person', value: 'person' },
  { label: 'By category', value: 'category' },
  { label: 'Largest first', value: 'amount' },
  { label: 'Missing first', value: 'missing' },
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
  const values = point ? [...point.history, point.value] : []
  return { item, latest, active, recorded, color: group?.color, icon: item.icon ?? group?.icon, values }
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
const editor = ref<Entry>()
const text = ref('')
const debtGroups = computed(() => type.value === 'liability')
const sections = computed(() => {
  if (type.value === 'income' && visible.value.some(row => !row.active)) {
    return [
      { title: 'Active income sources', closed: false, items: visible.value.filter(row => row.active) },
      { title: 'Closed income sources', closed: true, items: visible.value.filter(row => !row.active && !row.item.archived) },
      { title: 'Archived income sources', closed: true, items: visible.value.filter(row => row.item.archived) },
    ].filter(group => group.items.length)
  }
  if (!debtGroups.value) return [{ title: '', closed: false, items: visible.value }]
  return [
    { title: 'Active debts', closed: false, items: visible.value.filter(row => row.active) },
    { title: 'Closed debts', closed: true, items: visible.value.filter(row => !row.active) },
  ].filter(group => group.items.length)
})
const saving = ref(false)
const issue = ref('')
function start(row: ReturnType<typeof detail>) {
  text.value = amountText(row.recorded ? row.latest!.value : null)
  editor.value = row.item
  issue.value = ''
}
const earlier = computed(() => editor.value && balances.value.get(editor.value.id)?.previous)
watch(month, () => { editor.value = undefined })
async function submit() {
  if (saving.value || !editor.value) return
  const value = parseAmount(text.value)
  if (value === null || !Number.isFinite(value)) {
    issue.value = 'Enter a valid amount.'
    return
  }
  saving.value = true
  try {
    await saveAmount(editor.value.id, month.value, type.value === 'liability' ? -Math.abs(value) : value)
    editor.value = undefined
  } catch (e) {
    issue.value = e instanceof Error ? e.message : 'Could not save your balance.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="inventory" :class="{ 'inventory-income': type === 'income' }">
    <FilterBar v-if="rows.length" v-model="search" label="Find an item" placeholder="Find an item" :applied="applied" @reset="clear">
      <Select v-model="person" :options="people" option-label="name" option-value="id" placeholder="All people" aria-label="Filter by person" show-clear />
      <Select v-model="category" :options="categories" option-label="name" option-value="id" placeholder="All categories" aria-label="Filter by category" show-clear />
      <Select v-model="sort" :options="sorting" option-label="label" option-value="value" aria-label="Sort items" />
    </FilterBar>
    <div v-if="!visible.length" class="wt-card inventory-empty">
      <Glyph :type="type" name="" />
      <h2>{{ rows.length ? 'No matches' : 'Add your first ' + noun }}</h2>
      <Button v-if="rows.length" label="Show all items" outlined @click="clear" />
      <Button v-else :label="'Add ' + noun" icon="pi pi-plus" @click="$emit('create')" />
    </div>
    <template v-else v-for="group of sections" :key="group.title">
      <h2 v-if="group.title" class="inventory-heading" :class="{ 'is-closed': group.closed }">
        <Archive v-if="group.closed" aria-hidden="true" /><Banknote v-else-if="type === 'income'" aria-hidden="true" /><CreditCard v-else aria-hidden="true" />
        {{ group.title }} <span>{{ group.items.length }}</span>
      </h2>
      <section class="inventory-list" :class="{ 'is-closed': group.closed }" :aria-label="group.title || noun + ' list'">
        <header class="inventory-head">
          <span>Item</span><span>Owner</span><span>Category</span>
          <span class="inventory-chart">Last 12 months</span>
          <span class="inventory-value">Last recorded</span><span></span>
        </header>
        <article v-for="({ item, active, recorded, values, latest, color, icon }, index) in group.items" :key="item.id" class="inventory-item"
          :style="{ '--tint': color }">
          <button type="button" class="inventory-name" :aria-label="'Open ' + item.name" @click="$emit('edit', item)">
            <Glyph :type="type" :icon="icon" :color="color" :index="index" :name="item.name + ' ' + item.categoryName" />
            <span><b>{{ item.name }}</b><small v-if="item.archived">Archived</small><small v-else-if="item.closed_at">{{ active ? 'Closes after ' : 'Closed ' }}{{ formatMonth(item.closed_at, 'short') }}</small>
              <small v-else-if="item.notes" :title="item.notes">{{ item.notes }}</small></span>
          </button>
          <span class="inventory-owner">{{ item.personName }}</span>
          <span class="inventory-group"><i :style="{ background: color }"></i>{{ item.categoryName }}</span>
          <div class="inventory-chart">
            <BalanceTrace :name="item.name" :color="color" :months="months" :values="values" />
          </div>
          <component :is="item.archived ? 'div' : 'button'" class="inventory-value" :type="item.archived ? undefined : 'button'"
            :aria-label="item.archived ? undefined : 'Update amount for ' + item.name" :disabled="!item.archived && (reading || !active)" @click="active && start(detail(item))">
            <b v-if="reading && !latest">—</b>
            <b v-else-if="latest" :class="{ 'is-debt': latest.value < 0 }">{{ formatEur(latest.value) }}</b>
            <b v-else-if="active" class="inventory-add"><Plus />Add amount</b><b v-else>—</b>
            <small v-if="latest">{{ formatMonth(latest.year_month, 'short') }}<template v-if="active && !recorded"> · Update</template></small>
          </component>
          <div class="inventory-actions">
            <span v-if="debtGroups" class="inventory-status">{{ active ? 'Active' : 'Closed' }}</span>
            <RouterLink :to="{path:'/data-points',query:{asset:item.id}}" :aria-label="'History for ' + item.name" title="History"><History /></RouterLink>
            <button v-if="type === 'income'" type="button" class="inventory-archive" :disabled="archiving || reading"
              :title="item.archived ? 'Allow new entries' : 'Keep history and hide from new entries'"
              :aria-label="(item.archived ? 'Restore ' : 'Archive ') + item.name" @click="$emit('archive', item)">
              <ArchiveRestore v-if="item.archived" /><Archive v-else /><span>{{ item.archived ? 'Restore' : 'Archive' }}</span>
            </button>
            <button type="button" title="Edit" :aria-label="'Edit ' + noun + ' ' + item.name" @click="$emit('edit', item)"><Pencil /></button>
            <button type="button" title="Delete" class="remove" :aria-label="'Delete ' + noun + ' ' + item.name" @click="$emit('remove', item)"><Trash2 /></button>
          </div>
        </article>
      </section>
    </template>
    <Dialog v-if="editor" visible modal :draggable="false" :header="editor.name" :style="{ width: '26rem' }" :closable="!saving" :dismissable-mask="!saving" @update:visible="editor = undefined">
      <form id="inventory-balance" class="amount-popup" @submit.prevent="submit">
        <label for="item-balance">{{ type === 'liability' ? 'Amount owed' : type === 'income' ? 'Received' : 'Balance' }} · {{ formatMonth(month) }}</label>
        <input id="item-balance" v-model="text" autofocus class="wt-field" type="text" inputmode="decimal" placeholder="0,00 €" @focus="($event.target as HTMLInputElement).select()" />
        <p v-if="type === 'liability'">Debt is saved as a negative balance.</p>
        <button v-if="earlier" class="copy-amount" type="button" @click="text = amountText(earlier.value)">Use {{ formatMonth(earlier.year_month, 'short') }} · {{ formatEur(earlier.value) }}</button>
        <p v-if="issue" role="alert">{{ issue }}</p>
      </form>
      <template #footer>
        <RouterLink class="earlier-month" :to="{path:'/monthly-update',query:{month,asset:editor.id}}">Other months</RouterLink>
        <Button label="Cancel" severity="secondary" outlined :disabled="saving" @click="editor = undefined" />
        <Button form="inventory-balance" label="Save" :loading="saving" type="submit" />
      </template>
    </Dialog>
  </div>
</template>
