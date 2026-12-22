<script setup lang="ts">
import { itemLabels } from '../../utils/itemLabels'
import { tr } from '../../i18n'
import { ref, computed, watch } from 'vue'
import { itemRole, properties } from '../../../../server/src/shared/itemRoles'
import type { Asset, Category, Person, CreateAssetPayload, UpdateAssetPayload } from '../../types/index'
import type { MonthlyLink } from '../../types/budget'
import { inputCents, receivedCents } from '../../utils/budget'
import IconField from '../ui/IconField.vue'
import NewReference from '../../design/NewReference.vue'
import { parseAmount } from '../../utils/format'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import Button from 'primevue/button'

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
  items: Asset[]
  allCategories: Category[]
  saving: boolean
  saveError: string | null
  onSave: (payload: CreateAssetPayload | UpdateAssetPayload, balance?: { amount: number; month: string }, plan?: MonthlyLink) => void
  onCancel: () => void
}>()

const addingCategory = ref(false)
const more = ref(false)
const amount = ref('')
const monthlyIncome = ref(true)
const received = ref(false)
const actual = ref('')
const payment = ref('')
const recurring = computed(() => props.kind === 'cash-inflow' && monthlyIncome.value)
function initial(records: Person[] | undefined, preferred: string | undefined) {
  return records?.find(r => r.id === preferred)?.id ?? records?.[0]?.id ?? ''
}
const icon = ref(props.item?.icon ?? undefined)
const iconColor = ref(props.item?.icon_color ?? undefined)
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
const dialogTitle = computed(() => {
  const create = props.mode === 'create'
  if (props.kind === 'liability') return tr(create ? 'createDebt' : 'modifyDebt')
  if (props.kind === 'cash-inflow') return tr(create ? 'addIncomeSource' : 'modifyIncome')
  return tr(create ? 'createAsset' : 'modifyAsset')
})
const nameLabel = computed(() => itemLabels[itemRole(selectedCategory.value)])
const propertyId = ref(props.item?.property_id ?? null)
const propertyOptions = computed(() => properties(props.allCategories, props.items))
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

const personOptions = computed(() => props.persons ?? [])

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
  if (props.saving || addingCategory.value) return
  if (!name.value.trim()) {
    validationError.value = nameLabel.value + ' ' + tr('isRequired')
    return
  }
  if (!categoryId.value) {
    validationError.value = tr('categoryIsRequired')
    return
  }
  if (!personId.value) {
    validationError.value = tr('personIsRequired')
    return
  }
  const yearMonthRe = /^\d{4}-(0[1-9]|1[0-2])$/
  const value = parseAmount(amount.value)
  if (value !== null && (!Number.isFinite(value) || !yearMonthRe.test(firstMonth.value))) {
    validationError.value = tr('enterAValidAmountAndMonth')
    return
  }
  const from = showFrom.value.trim()
  const until = showUntil.value.trim()
  if (from && !yearMonthRe.test(from)) {
    validationError.value = tr('monthlyEntryFromMustBeYYYYMM')
    return
  }
  if (until && !yearMonthRe.test(until)) {
    validationError.value = tr('monthlyEntryThroughMustBeYYYYMM')
    return
  }
  if (props.mode === 'edit' && isClosed.value && !yearMonthRe.test(closeMonth.value)) {
    validationError.value = tr('closingMonthIsRequiredAndMustBeYYYY')
    return
  }
  if (from && until && from > until) {
    validationError.value = tr('monthlyEntryFromMustBeOnOrBefore')
    return
  }
  validationError.value = null
  const iconChange = icon.value === (props.item?.icon ?? undefined) ? {} : { icon: icon.value ?? null }
  const colorChange = iconColor.value === (props.item?.icon_color ?? undefined) ? {} : { icon_color: iconColor.value ?? null }
  const storedRate = rateInput.value !== null ? rateInput.value / 100 : null
  if (props.mode === 'create') {
    const firstAmount = value === null ? undefined : props.kind === 'liability' ? -Math.abs(value) : value
    const monthly = recurring.value ? amount.value : payment.value
    let plan: MonthlyLink | undefined
    if (monthly.trim()) {
      if (!yearMonthRe.test(firstMonth.value)) {
        validationError.value = tr('chooseAStartingMonth')
        return
      }
      try {
        plan = { month: firstMonth.value, amount_cents: inputCents(monthly) }
        if (recurring.value && received.value) plan.initial_value = actual.value.trim() ? receivedCents(actual.value) / 100 : plan.amount_cents / 100
        if (props.kind === 'liability') plan.initial_value = firstAmount
      } catch {
        validationError.value = tr('enterANonnegativeAmountWithUpToTwo')
        return
      }
    }
    props.onSave({
      ...iconChange,
      ...colorChange,
      name: name.value.trim(),
      category_id: categoryId.value,
      property_id: propertyId.value,
      include_in_current_wealth: includeCurrent.value,
      include_in_projections: includeProjection.value,
      projected_yearly_growth: storedRate,
      notes: notes.value.trim() || undefined,
      person_id: personId.value,
      show_from: from || null,
      show_until: until || null,
    }, plan || firstAmount === undefined ? undefined : { amount: firstAmount, month: firstMonth.value }, plan)
  } else {
    props.onSave({
      closed_at: isClosed.value ? closeMonth.value : null,
      ...iconChange,
      ...colorChange,
      name: name.value.trim(),
      category_id: categoryId.value,
      property_id: propertyId.value,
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
    :header="dialogTitle"
    :visible="true"
    @update:visible="(v) => !v && onCancel()"
    :style="{ width: '100%', maxWidth: '32rem' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    modal
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
  >
    <div class="mb-3 flex items-end gap-3">
      <IconField v-model="icon" v-model:item-color="iconColor" household :disabled="saving"
        kind="item" :name="name" :color="selectedCategory?.color" :category="selectedCategory?.name"
        :fallback="selectedCategory?.icon" :section="kind === 'cash-inflow' ? 'income' : kind === 'expense' ? 'costs' : kind ?? 'asset'" />
      <div class="min-w-0 flex-1">
        <label for="asset-name" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ nameLabel }}</label>
        <InputText id="asset-name" :autofocus="true" @keydown.enter.prevent="handleSubmit()" v-model="name" class="w-full" />
      </div>
    </div>
    <div class="reference-field">
      <label id="asset-category-label">{{ $t('category') }}</label>
      <Select v-model="categoryId" :placeholder="$t('chooseACategory')" aria-labelledby="asset-category-label" :options="categories" option-label="name" option-value="id" class="w-full" />
      <NewReference :kind="kind ?? 'asset'"  :colors="categories.map(c => c.color)" @created="categoryId = $event" @editing="addingCategory = $event" />
    </div>
    <div class="reference-field">
      <label id="asset-person-label">{{ $t('person') }}</label>
      <Select v-model="personId" :placeholder="$t('chooseAPerson')" aria-labelledby="asset-person-label" :options="personOptions" option-label="name" option-value="id" class="w-full" />
      <p v-if="!personOptions.length" class="text-sm">{{ $t('addAHouseholdMemberInHouseholdPeopleFirst') }}</p>
    </div>
    <div v-if="kind !== 'asset' && propertyOptions.length" class="reference-field">
      <label id="item-property-label">{{ $t('linkedPropertyOptional') }}</label>
      <Select v-model="propertyId" :placeholder="$t('noProperty')" aria-labelledby="item-property-label" :options="propertyOptions" option-label="name" option-value="id" show-clear class="w-full" />
    </div>
    <div v-if="mode === 'create'" class="first-amount">
      <label>{{ kind === 'liability' ? $t('amountOwed') : recurring ? $t('expectedIncome') : kind === 'cash-inflow' ? $t('incomeReceived') : $t('balance') }} {{ $t('optional') }}
        <input v-model="amount" class="wt-field w-full" type="text" inputmode="decimal" placeholder="0,00" @keydown.enter.prevent="handleSubmit" />
      </label>
      <label>{{ $t('month') }}
        <input v-model="firstMonth" class="wt-field w-full" type="month" />
      </label>
      <div v-if="kind === 'cash-inflow'" class="budget-setup">
        <label><input v-model="monthlyIncome" type="checkbox" /> {{ $t('includeInMyMonthlyBudget') }}</label>
        <p v-if="recurring && !amount.trim()">{{ $t('enterAnExpectedAmountToStartAMonthly') }}</p>
        <p v-else-if="recurring && !received">{{ $t('confirmPaymentsInBudgetOrBalances') }}</p>
        <template v-if="recurring && amount.trim()">
          <label><input v-model="received" type="checkbox" /> {{ $t('alreadyReceivedForThisMonth') }}</label>
          <label v-if="received" class="received-input">{{ $t('amountReceived') }}
            <input v-model="actual" class="wt-field" type="text" inputmode="decimal" :placeholder="amount" @keydown.enter.prevent="handleSubmit" />
          </label>
        </template>
      </div>
      <div v-if="kind === 'liability'" class="budget-setup">
        <label class="received-input">{{ $t('monthlyPaymentOptional') }}
          <input v-model="payment" class="wt-field" type="text" inputmode="decimal" placeholder="0,00" @keydown.enter.prevent="handleSubmit" />
        </label>
        <p>{{ $t('paymentsAppearInBudgetFromThisMonthUpdate') }}</p>
      </div>
    </div>
    <button type="button" class="more-fields" :aria-expanded="more" @click="more = !more">
      {{ more ? $t('hideDetails') : kind === 'cash-inflow' ? $t('notesAndDates') : $t('notesDatesAndSettings') }}<i :class="more ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" />
    </button>
    <div v-show="more">
    <div class="mb-3">
      <label for="asset-notes" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('notesOptional') }}</label>
      <InputText id="asset-notes" v-model="notes" class="w-full" />
    </div>
    <div v-if="kind === 'asset'" class="mb-3">
      <label for="asset-rate" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('annualProjectionRateOptional') }}</label>
      <InputNumber v-model="rateInput" input-id="asset-rate" :min="-100" :max="100" suffix=" %" :min-fraction-digits="0" :max-fraction-digits="4" class="w-full" :placeholder="$t('eG8')" />
      <p v-if="selectedCategory?.type !== 'cash-inflow'" class="mt-1 text-xs text-gray-500 dark:text-zinc-400">{{ $t('leaveBlankToInheritTheCategorySRate') }}</p>
    </div>
    <p v-else-if="kind === 'cash-inflow'" class="mb-3 text-xs text-gray-500 dark:text-zinc-400">{{ $t('incomeIsTrackedSeparatelyFromNetWorthA') }}</p>

    <div class="mb-3 grid gap-3 sm:grid-cols-2">
      <div>
        <label for="asset-show-from" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('monthlyEntryFromOptional') }}</label>
        <input
          id="asset-show-from"
          type="month"
          v-model="showFrom"
          class="wt-field w-full"
          :placeholder="$t('yyyyMM')"
        />
      </div>
      <div>
        <label for="asset-show-until" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('monthlyEntryThroughOptional') }}</label>
        <input
          id="asset-show-until"
          type="month"
          v-model="showUntil"
          class="wt-field w-full"
          :placeholder="$t('yyyyMM')"
        />
      </div>
    </div>
    <p class="mb-3 text-xs text-gray-500 dark:text-zinc-400">{{ $t('theseDatesOnlyControlWhichMonthsShowThis') }}</p>
    <details v-if="kind !== 'cash-inflow'" class="mb-4 rounded-lg border border-gray-200 p-3 dark:border-zinc-700">
      <summary class="cursor-pointer text-sm font-semibold">{{ $t('advanced') }}</summary>
      <p class="mt-2 text-xs text-gray-500 dark:text-zinc-400">{{ $t('inheritUsesTheSelectedCategorySSettingCurrent') }}</p>
      <fieldset class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-700"><legend class="px-1 text-sm font-medium">{{ $t('currentWealth') }}</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeCurrent" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-current-inclusion" :value="null" /> {{ $t(selectedCategory?.include_in_current_wealth === false ? 'inheritExcluded' : 'inheritIncluded') }}</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeCurrent" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-current-inclusion" :value="true" /> {{ $t('include') }}</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeCurrent" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-current-inclusion" :value="false" /> {{ $t('exclude') }}</label>
        </div>
      </fieldset>
      <fieldset class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-zinc-700"><legend class="px-1 text-sm font-medium">{{ $t('projections') }}</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeProjection" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-projection-inclusion" :value="null" /> {{ $t(selectedCategory?.include_in_projections === false ? 'inheritExcluded' : 'inheritIncluded') }}</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeProjection" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-projection-inclusion" :value="true" /> {{ $t('include') }}</label>
          <label class="inline-flex min-h-11 items-center gap-2"><input v-model="includeProjection" type="radio" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" name="asset-projection-inclusion" :value="false" /> {{ $t('exclude') }}</label>
        </div>
      </fieldset>
      <p v-if="futureOnly" class="mb-0 mt-3 text-xs text-gray-500 dark:text-zinc-400">{{ $t('startsProjectionsAtTheFirstEntryAfterThe') }}</p>
    </details>

    </div>
    <div v-if="mode === 'edit'">
      <label class="inline-flex min-h-11 items-center gap-2 text-sm font-medium"><input v-model="isClosed" type="checkbox" class="accent-emerald-600 dark:accent-[var(--wt-accent)]" /> {{ $t('closed') }}</label>
      <div v-if="isClosed" class="mt-2">
        <label for="closing-month" class="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-300">{{ $t('closingMonth') }}</label>
        <input id="closing-month" v-model="closeMonth" type="month" required :aria-invalid="!!validationError && !closeMonth" aria-describedby="closing-help" class="wt-field w-full" />
        <p v-if="kind !== 'asset'" class="mt-2 text-xs">{{ $t('linkedBudgetEntriesStopAfterThisMonth') }}</p>
        <p id="closing-help" class="mt-2 text-xs text-gray-500 dark:text-zinc-400">{{ selectedCategory?.type === 'cash-inflow' ? $t('thisItemRemainsActiveThroughTheClosingMonth') : $t('recordAFinalZeroValueForTheClosing') }}</p>
      </div>
    </div>
    <p v-if="validationError" role="alert" class="text-xs text-red-600 mt-2">{{ validationError }}</p>
    <p v-if="saveError" role="alert" class="text-xs text-red-600 mt-2">{{ saveError }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="$t('cancel')" severity="secondary" outlined @click="onCancel" type="button" />
        <Button :label="saving ? $t('saving') : $t('save')" :disabled="saving || addingCategory" @click="handleSubmit" type="button" />
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.budget-setup { display: grid; grid-column: 1 / -1; gap: .42rem; padding: .8rem; border-radius: var(--wt-radius); background: var(--wt-selected); }
.first-amount .budget-setup label { flex-direction: row; align-items: center; justify-content: flex-start; gap: .6rem; font-size: .88rem; font-weight: 500; cursor: pointer; min-height: 2rem; }
.first-amount .budget-setup .received-input { display: grid; grid-template-columns: minmax(0, 1fr) minmax(6rem, 42%); cursor: auto; }
.budget-setup input[type=checkbox] { width: 1rem; height: 1rem; flex: none; accent-color: var(--wt-accent); }
.budget-setup p { margin: 0; line-height: 1.5; }
</style>
