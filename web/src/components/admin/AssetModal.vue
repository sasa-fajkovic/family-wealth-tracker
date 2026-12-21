<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Asset, Category, Person, CreateAssetPayload, UpdateAssetPayload } from '../../types/index'
import IconField from '../ui/IconField.vue'
import NewReference from '../../design/NewReference.vue'
import { parseAmount } from '../../utils/format'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import Button from 'primevue/button'

function toSlug(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

const props = defineProps<{
  mode: 'create' | 'edit'
  item?: Asset
  entityLabel?: string
  kind?: Category['type']
  preferredPerson?: string
  preferredCategory?: string
  preferredMonth?: string
  categories: Category[]
  persons?: Person[]
  existingIds?: string[]
  saving: boolean
  saveError: string | null
  onSave: (payload: CreateAssetPayload | UpdateAssetPayload, balance?: { amount: number; month: string }) => void
  onCancel: () => void
}>()

const addingPerson = ref(false)
const addingCategory = ref(false)
const more = ref(false)
const amount = ref('')
function initial(records: Person[] | undefined, preferred: string | undefined) {
  return records?.find(r => r.id === preferred)?.id ?? records?.[0]?.id ?? ''
}
const icon = ref(props.item?.icon ?? undefined)
const name = ref(props.mode === 'edit' ? props.item!.name : '')
const categoryId = ref(props.mode === 'edit' ? props.item!.category_id : initial(props.categories, props.preferredCategory))
const personId = ref(props.mode === 'edit' ? props.item!.person_id : initial(props.persons, props.preferredPerson))
const rateInput = ref<number | null>(
  props.item?.projected_yearly_growth !== null && props.item?.projected_yearly_growth !== undefined
    ? props.item.projected_yearly_growth * 100
    : null
)
const includeCurrent = ref<boolean | null>(props.item?.include_in_current_wealth ?? null)
const includeProjection = ref<boolean | null>(props.item?.include_in_projections ?? null)
const selectedCategory = computed(() => props.categories.find(category => category.id === categoryId.value))
const futureOnly = computed(() =>
  !(includeCurrent.value ?? selectedCategory.value?.include_in_current_wealth ?? true) &&
  (includeProjection.value ?? selectedCategory.value?.include_in_projections ?? true),
)
const notes = ref(props.mode === 'edit' ? (props.item!.notes ?? '') : '')
const showFrom = ref(props.mode === 'edit' ? (props.item!.show_from ?? '') : '')
const showUntil = ref(props.mode === 'edit' ? (props.item!.show_until ?? '') : '')
const isClosed = ref(!!props.item?.closed_at)
const currentDate = new Date()
const currentMonth = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`
const firstMonth = ref(props.preferredMonth?.match(/^\d{4}-(0[1-9]|1[0-2])$/) ? props.preferredMonth : currentMonth)
const closeMonth = ref(props.item?.closed_at ?? currentMonth)
const validationError = ref<string | null>(null)

const slugPreview = computed(() => props.mode === 'create' ? toSlug(name.value) : props.item!.id)
const personOptions = computed(() => props.persons ?? [])

const slugConflict = computed(() => {
  if (props.mode !== 'create') return false
  const slug = slugPreview.value
  if (!slug) return false
  return (props.existingIds ?? []).includes(slug)
})

watch(() => props.categories, (list) => {
  if (props.mode === 'create' && !categoryId.value && list[0]) {
    categoryId.value = initial(list, props.preferredCategory)
  }
})

watch(() => props.persons, (list) => {
  if (props.mode === 'create' && !personId.value && list?.[0]) {
    personId.value = initial(list, props.preferredPerson)
  }
})

function handleSubmit() {
  if (props.saving || addingCategory.value || addingPerson.value) return
  if (!name.value.trim()) {
    validationError.value = 'Name is required'
    return
  }
  if (!categoryId.value) {
    validationError.value = 'Category is required'
    return
  }
  if (!personId.value) {
    validationError.value = 'Person is required'
    return
  }
  if (slugConflict.value) {
    validationError.value = `An entry with id '${slugPreview.value}' already exists. Choose a different name.`
    return
  }
  const yearMonthRe = /^\d{4}-(0[1-9]|1[0-2])$/
  const value = parseAmount(amount.value)
  if (value !== null && (!Number.isFinite(value) || !yearMonthRe.test(firstMonth.value))) {
    validationError.value = 'Enter a valid amount and month.'
    return
  }
  const from = showFrom.value.trim()
  const until = showUntil.value.trim()
  if (from && !yearMonthRe.test(from)) {
    validationError.value = 'Monthly entry from must be YYYY-MM'
    return
  }
  if (until && !yearMonthRe.test(until)) {
    validationError.value = 'Monthly entry through must be YYYY-MM'
    return
  }
  if (props.mode === 'edit' && isClosed.value && !yearMonthRe.test(closeMonth.value)) {
    validationError.value = 'Closing month is required and must be YYYY-MM'
    return
  }
  if (from && until && from > until) {
    validationError.value = 'Monthly entry from must be on or before Monthly entry through'
    return
  }
  validationError.value = null
  const iconChange = icon.value === (props.item?.icon ?? undefined) ? {} : { icon: icon.value ?? null }
  const storedRate = rateInput.value !== null ? rateInput.value / 100 : null
  if (props.mode === 'create') {
    props.onSave({
      ...iconChange,
      name: name.value.trim(),
      category_id: categoryId.value,
      include_in_current_wealth: includeCurrent.value,
      include_in_projections: includeProjection.value,
      projected_yearly_growth: storedRate,
      notes: notes.value.trim() || undefined,
      person_id: personId.value,
      show_from: from || null,
      show_until: until || null,
    }, value === null ? undefined : {
      amount: props.kind === 'liability' ? -Math.abs(value) : value,
      month: firstMonth.value,
    })
  } else {
    props.onSave({
      closed_at: isClosed.value ? closeMonth.value : null,
      ...iconChange,
      name: name.value.trim(),
      category_id: categoryId.value,
      include_in_current_wealth: includeCurrent.value,
      include_in_projections: includeProjection.value,
      projected_yearly_growth: storedRate,
      notes: notes.value.trim(),
      person_id: personId.value,
      show_from: from || null,
      show_until: until || null,
    })
  }
}
</script>

<template>
  <Dialog
    :header="`${mode === 'create' ? 'Add' : 'Edit'} ${entityLabel ?? 'Asset'}`"
    :visible="true"
    @update:visible="(v) => !v && onCancel()"
    :style="{ width: '100%', maxWidth: '32rem' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    modal
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
  >
    <div class="mb-3 flex items-end gap-3">
      <IconField v-model="icon" household :disabled="saving"
        kind="item" :name="name" :color="selectedCategory?.color" :category="selectedCategory?.name"
        :fallback="selectedCategory?.icon" :section="kind === 'cash-inflow' ? 'income' : kind ?? 'asset'" />
      <div class="min-w-0 flex-1">
        <label for="asset-name" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Name</label>
        <InputText id="asset-name" :autofocus="true" @keydown.enter.prevent="handleSubmit()" v-model="name" class="w-full" />
      </div>
    </div>
    <div v-if="slugConflict" class="mb-3">
      <label for="asset-slug" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">ID (slug) — read only</label>
      <input id="asset-slug" type="text" :value="slugPreview" readonly class="wt-field w-full cursor-not-allowed" />
      <p v-if="slugConflict" class="text-xs text-red-600 mt-1">An entry with id '{{ slugPreview }}' already exists.</p>
    </div>
    <div class="reference-field">
      <label id="asset-category-label">Category</label>
      <Select v-model="categoryId" placeholder="Choose a category" aria-labelledby="asset-category-label" :options="categories" option-label="name" option-value="id" class="w-full" />
      <NewReference :kind="kind" :colors="categories.map(c => c.color)" @created="categoryId = $event" @editing="addingCategory = $event" />
    </div>
    <div class="reference-field">
      <label id="asset-person-label">Person</label>
      <Select v-model="personId" placeholder="Choose a person" aria-labelledby="asset-person-label" :options="personOptions" option-label="name" option-value="id" class="w-full" />
      <NewReference @created="personId = $event" @editing="addingPerson = $event" />
    </div>
    <div v-if="mode === 'create'" class="first-amount">
      <label>{{ kind === 'liability' ? 'Amount owed' : kind === 'cash-inflow' ? 'Income' : 'Balance' }} (€) · optional
        <input v-model="amount" class="wt-field w-full" type="text" inputmode="decimal" placeholder="0,00" @keydown.enter.prevent="handleSubmit" />
      </label>
      <label>Month
        <input v-model="firstMonth" class="wt-field w-full" type="month" />
      </label>
      <p v-if="kind === 'liability'">Debt is saved as a negative balance.</p>
    </div>
    <button type="button" class="more-fields" :aria-expanded="more" @click="more = !more">
      {{ more ? 'Hide details' : kind === 'cash-inflow' ? 'Notes and dates' : 'Notes, dates and settings' }}<i :class="more ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" />
    </button>
    <div v-show="more">
    <div class="mb-3">
      <label for="asset-notes" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Notes (optional)</label>
      <InputText id="asset-notes" v-model="notes" class="w-full" />
    </div>
    <div v-if="kind !== 'cash-inflow'" class="mb-3">
      <label for="asset-rate" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Annual projection rate (%) — optional</label>
      <InputNumber v-model="rateInput" input-id="asset-rate" suffix=" %" :min-fraction-digits="0" :max-fraction-digits="4" class="w-full" placeholder="e.g. 8" />
      <p v-if="selectedCategory?.type !== 'cash-inflow'" class="mt-1 text-xs text-gray-500 dark:text-zinc-400">Leave blank to inherit the category rate; 0% overrides it. This is an assumption for future balances, not a measured return.</p>
      <p v-if="selectedCategory?.type === 'liability'" class="mt-1 text-xs text-gray-500 dark:text-zinc-400">Zero keeps the projected debt balance unchanged; a negative rate assumes it shrinks annually. This does not record repayments or income.</p>
      <p v-if="selectedCategory?.type === 'cash-inflow'" class="mt-1 text-xs text-gray-500 dark:text-zinc-400">This rate is stored but unused for income. Income totals use recorded entries; future entries are plans.</p>
    </div>


    <div class="mb-3 grid gap-3 sm:grid-cols-2">
      <div>
        <label for="asset-show-from" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Monthly entry from (optional)</label>
        <input
          id="asset-show-from"
          type="month"
          v-model="showFrom"
          class="wt-field w-full"
          placeholder="YYYY-MM"
        />
      </div>
      <div>
        <label for="asset-show-until" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Monthly entry through (optional)</label>
        <input
          id="asset-show-until"
          type="month"
          v-model="showUntil"
          class="wt-field w-full"
          placeholder="YYYY-MM"
        />
      </div>
    </div>
    <p class="mb-3 text-xs text-gray-500 dark:text-zinc-400">These dates only control which months show this item in Balances › Update. They do not close it or change wealth totals, history, or projections.</p>
    <details v-if="kind !== 'cash-inflow'" class="mb-4 rounded-lg border border-gray-200 p-3 dark:border-zinc-700">
      <summary class="cursor-pointer text-sm font-semibold">Advanced</summary>
      <p class="mt-2 text-xs text-gray-500 dark:text-zinc-400">Inherit uses the selected category's setting. Current wealth inclusion also applies to historical wealth totals; recorded entries remain accessible.</p>
      <fieldset class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-700"><legend class="px-1 text-sm font-medium">Current wealth</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeCurrent" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-current-inclusion" :value="null" /> Inherit ({{ selectedCategory?.include_in_current_wealth === false ? 'excluded' : 'included' }})</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeCurrent" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-current-inclusion" :value="true" /> Include</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeCurrent" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-current-inclusion" :value="false" /> Exclude</label>
        </div>
      </fieldset>
      <fieldset class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-zinc-700"><legend class="px-1 text-sm font-medium">Projections</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeProjection" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-projection-inclusion" :value="null" /> Inherit ({{ selectedCategory?.include_in_projections === false ? 'excluded' : 'included' }})</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeProjection" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-projection-inclusion" :value="true" /> Include</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeProjection" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-projection-inclusion" :value="false" /> Exclude</label>
        </div>
      </fieldset>
      <p v-if="futureOnly" class="mb-0 mt-3 text-xs text-gray-500 dark:text-zinc-400">Starts projections at the first entry after the current month. Earlier estimates are excluded; no future entry means no projected contribution.</p>
    </details>
    <p v-if="kind === 'cash-inflow'" class="mb-3 text-xs text-gray-500 dark:text-zinc-400">Income is tracked separately on the Income page.</p>
    </div>
    <div v-if="mode === 'edit'">
      <label class="inline-flex min-h-11 items-center gap-2 text-sm font-medium"><input v-model="isClosed" type="checkbox" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" /> Closed</label>
      <div v-if="isClosed" class="mt-2">
        <label for="closing-month" class="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-300">Closing month</label>
        <input id="closing-month" v-model="closeMonth" type="month" required :aria-invalid="!!validationError && !closeMonth" aria-describedby="closing-help" class="wt-field w-full" />
        <p id="closing-help" class="mt-2 text-xs text-gray-500 dark:text-zinc-400">{{ selectedCategory?.type === 'cash-inflow' ? 'This item remains active through the closing month.' : 'Record a final zero value for the closing month before closing. This item remains active through that month.' }}</p>
      </div>
    </div>
    <p v-if="validationError" role="alert" class="text-xs text-red-600 mt-2">{{ validationError }}</p>
    <p v-if="saveError" role="alert" class="text-xs text-red-600 mt-2">{{ saveError }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button label="Cancel" severity="secondary" outlined @click="onCancel" type="button" />
        <Button :label="saving ? 'Saving…' : 'Save'" :disabled="saving || slugConflict || addingPerson || addingCategory" @click="handleSubmit" type="button" />
      </div>
    </template>
  </Dialog>
</template>
