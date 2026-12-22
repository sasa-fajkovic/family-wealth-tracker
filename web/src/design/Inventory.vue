<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { computed, inject, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Archive, ArchiveRestore, Banknote, CreditCard, History, CalendarDays, Pencil, Plus, Trash2 } from '@lucide/vue'
import Select from 'primevue/select'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { budgetMoney } from '../utils/budget'
import { isActiveItem } from '../utils/household'
import { inventoryKey, saveAmount } from './inventory'
import type { Category, Asset, Person } from '../types'
import { properties } from '../../../server/src/shared/itemRoles'
import PropertyDetails from './PropertyDetails.vue'
import FilterBar from './FilterBar.vue'
import BalanceTrace from './BalanceTrace.vue'
import { formatEur, formatMonth, amountText, parseAmount } from '../utils/format'
import Glyph from './Glyph.vue'

type Entry = Asset & { categoryName: string; personName: string }
const props = defineProps<{ rows: Entry[]; kind: Exclude<Category['type'], 'expense'>; people: Person[]; categories: Category[]; archiving: boolean }>()
defineEmits<{ create: []; edit: [item: Entry]; remove: [item: Entry]; archive: [item: Entry] }>()
const { balances, reading, month, months, categories: allTypes, items } = inject(inventoryKey)!
const homes = computed(() => new Map(properties(allTypes.value, items.value).map(item => [item.id, item])))
const selectedHome = ref<string>()
const home = computed(() => selectedHome.value && homes.value.get(selectedHome.value))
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
  const values = point ? [...point.history, point.value] : []
  return { item, latest, active, recorded, plan: point?.plan, color: group?.color, icon: item.icon ?? group?.icon, values }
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
const saving = ref(false)
const issue = ref('')
function start(row: ReturnType<typeof detail>) {
  const expected = type.value === 'income' && row.plan?.status === 'scheduled' ? row.plan.amount_cents / 100 : null
  text.value = amountText(row.recorded ? row.latest!.value : expected)
  editor.value = row.item
  issue.value = ''
}
const earlier = computed(() => editor.value && balances.value.get(editor.value.id)?.previous)
watch(month, () => { editor.value = undefined })
async function submit() {
  if (saving.value || !editor.value) return
  const value = parseAmount(text.value)
  if (value === null || !Number.isFinite(value)) {
    issue.value = tr('enterAValidAmount')
    return
  }
  saving.value = true
  try {
    await saveAmount(editor.value.id, month.value, type.value === 'liability' ? -Math.abs(value) : value)
    editor.value = undefined
  } catch (e) {
    issue.value = e instanceof Error ? e.message : tr('couldNotSaveYourBalance')
  } finally {
    saving.value = false
  }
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
          <span class="inventory-chart">{{ $t(group.closed ? 'recordedPeriod' : 'last12Months') }}</span>
          <span class="inventory-value">{{ $t('lastRecorded') }}</span><span></span>
        </header>
        <article v-for="({ item, active, recorded, values, latest, color, icon, plan }, index) in group.items" :key="item.id" class="inventory-item"
          :style="{ '--tint': color }">
          <button type="button" class="inventory-name" :aria-label="$t('open') + ' ' + item.name" @click="$emit('edit', item)">
            <Glyph :type="type" :icon="icon" :color="color" :item-color="item.icon_color" :index="index" :name="item.name + ' ' + item.categoryName" />
            <span><b>{{ item.name }}</b><small v-if="item.archived">{{ $t('archived') }}</small><small v-else-if="item.closed_at">{{ active ? $t('closesAfter') + ' ' : $t('closed') + ' ' }}{{ formatMonth(item.closed_at, 'short') }}</small>
              <small v-else-if="item.property_id">{{ homes.get(item.property_id)?.name }}</small>
              <small v-else-if="item.notes" :title="item.notes">{{ item.notes }}</small></span>
          </button>
          <span class="inventory-owner">{{ item.personName }}</span>
          <span class="inventory-group"><i :style="{ background: color }"></i>{{ item.categoryName }}</span>
          <div class="inventory-chart">
            <BalanceTrace :name="item.name" :color="color" :months="months" :values="values" :span="balances.get(item.id)?.span" />
          </div>
          <component :is="item.archived ? 'div' : 'button'" class="inventory-value" :type="item.archived ? undefined : 'button'"
            :aria-label="item.archived ? undefined : $t('updateAmountFor') + ' ' + item.name" :disabled="!item.archived && (reading || !active)" @click="active && start(detail(item))">
            <b v-if="reading && !latest">—</b>
            <b v-else-if="active && !recorded && type === 'income' && plan?.status === 'scheduled'" class="inventory-add"><Plus />{{ $t('confirmIncome') }}</b>
            <b v-else-if="latest" :class="{ 'is-debt': latest.value < 0 }">{{ formatEur(latest.value) }}</b>
            <b v-else-if="active" class="inventory-add"><Plus />{{ $t('addAmount') }}</b><b v-else>—</b>
            <small v-if="type === 'income' && plan?.status === 'scheduled' && active && !recorded">{{ formatMonth(month, 'short') }}</small>
            <small v-else-if="latest">{{ formatMonth(latest.year_month, 'short') }}<template v-if="active && !recorded"> {{ $t('update') }}</template></small>
          </component>
          <div class="inventory-footer">
            <template v-if="type !== 'asset' && active && !reading">
              <ActionLink v-if="plan?.status === 'scheduled'" class="budget-link" :to="{ path: '/budget', query: { month, item: plan.id } }"
                :aria-label="$t('editBudgetFor') + ' ' + item.name + ' · ' + formatMonth(month)">
                <CalendarDays aria-hidden="true" :size="16" />{{ type === 'income' ? $t('expectedLabel') : $t('paymentLabel') }} {{ budgetMoney(plan.amount_cents) }}
              </ActionLink>
              <RouterLink v-else-if="plan" class="budget-link" :to="{ path: '/budget', query: { month: plan.status === 'upcoming' ? plan.month : month } }">
                <CalendarDays aria-hidden="true" :size="16" />{{ plan.status === 'upcoming' ? $t('starts') + ' ' + formatMonth(plan.month, 'short') : $t('skippedThisMonth') }}
              </RouterLink>
              <ActionLink v-else class="budget-link" :to="{ path: '/budget', query: { month, add: type === 'income' ? 'income' : 'cost', asset: item.id } }"
                :aria-label="$t('add') + ' ' + item.name + ' ' + $t('toBudget')">
                <Plus aria-hidden="true" :size="16" />{{ $t('addToBudgetLabel') }}
              </ActionLink>
            </template>
            <button v-if="homes.has(item.id)" class="budget-link" type="button" @click="selectedHome = item.id">{{ $t('propertyDetails') }}</button>
            <div class="inventory-actions">
              <span v-if="debtGroups" class="inventory-status">{{ active ? $t('activeLabel') : $t('closed') }}</span>
              <RouterLink :to="{path:'/data-points',query:{asset:item.id}}" :aria-label="$t('historyFor') + ' ' + item.name" :title="$t('history')"><History /></RouterLink>
              <button v-if="type === 'income'" type="button" class="inventory-archive" :disabled="archiving || reading"
                :title="item.archived ? $t('allowNewEntriesSetUpFutureIncomeSeparately') : $t('keepHistoryAndStopBudgetingThisIncomeAfter')"
                :aria-label="(item.archived ? $t('restore') + ' ' : $t('archive') + ' ') + item.name" @click="$emit('archive', item)">
                <ArchiveRestore v-if="item.archived" /><Archive v-else /><span>{{ item.archived ? $t('restore') : $t('archive') }}</span>
              </button>
              <button type="button" :title="$t('edit')" :aria-label="$t('edit') + ' ' + noun + ' ' + item.name" @click="$emit('edit', item)"><Pencil /></button>
              <button type="button" :title="$t('deleteLabel')" class="remove" :aria-label="$t('deleteLabel') + ' ' + noun + ' ' + item.name" @click="$emit('remove', item)"><Trash2 /></button>
            </div>
          </div>
        </article>
      </section>
    </template>
    <PropertyDetails v-if="home" :property="home" @close="selectedHome = undefined" />
    <Dialog v-if="editor" visible modal :draggable="false" :header="editor.name" :style="{ width: '26rem' }" :closable="!saving" :dismissable-mask="!saving" @update:visible="editor = undefined">
      <form id="inventory-balance" class="amount-popup" @submit.prevent="submit">
        <label for="item-balance">{{ type === 'liability' ? $t('amountOwed') : type === 'income' ? $t('receivedLabel') : $t('balance') }} · {{ formatMonth(month) }}</label>
        <input id="item-balance" v-model="text" autofocus class="wt-field" type="text" inputmode="decimal" placeholder="0,00 €" @focus="($event.target as HTMLInputElement).select()" />
        <p v-if="type === 'liability'">{{ $t('debtIsSavedAsANegativeBalance') }}</p>
        <button v-if="earlier" class="copy-amount" type="button" @click="text = amountText(earlier.value)">{{ $t('use') }} {{ formatMonth(earlier.year_month, 'short') }} · {{ formatEur(earlier.value) }}</button>
        <p v-if="issue" role="alert">{{ issue }}</p>
      </form>
      <template #footer>
        <RouterLink class="earlier-month" :to="{path:'/monthly-update',query:{month,asset:editor.id}}">{{ $t('otherMonths') }}</RouterLink>
        <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="editor = undefined" />
        <Button form="inventory-balance" :label="$t('save')" :loading="saving" type="submit" />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.inventory-footer { grid-area: actions; align-self: end; display: flex; flex-direction: column; gap: .38rem; min-width: 0; }
.budget-link { display: flex; overflow-wrap: anywhere; align-items: center; gap: .35rem; padding: .35rem .5rem; min-height: 2rem; border-radius: .6rem; color: var(--wt-accent); background: var(--wt-selected); font-size: .83rem; font-weight: 580; }
.budget-link svg { flex: none; }
.budget-link:hover { box-shadow: inset 0 0 0 1px var(--wt-accent); }
</style>
