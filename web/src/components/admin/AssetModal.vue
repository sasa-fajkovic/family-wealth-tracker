<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed, reactive, watch } from 'vue'
import type { Asset, Category, Person, CreateAssetPayload, UpdateAssetPayload } from '../../types/index'
import CategoryOption from '../ui/CategoryOption.vue'
import ChosenItem from '../ui/ChosenItem.vue'
import ItemOption from '../ui/ItemOption.vue'
import IconField from '../ui/IconField.vue'
import NoteField from '../ui/NoteField.vue'
import { useEdited } from '../../composables/useEdited'
import { currentMonth, isMonth } from '../../utils/budget'
import { assetsIn, resolveInclusion } from '../../utils/household'
import { formatEur, formatMonth, parseAmount } from '../../utils/format'
import { rateFmt } from '../../utils/formatters'
import { hasKeyboard } from '../../utils/keyboard'
import { categoryLook, itemLooks } from '../../design/itemLook'
import { searchable } from '../../utils/searchable'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import Button from 'primevue/button'

const props = defineProps<{
  mode: 'create' | 'edit'
  item?: Asset
  kind: Exclude<Category['type'], 'expense'>
  preferredPerson?: string
  preferredCategory?: string
  preferredMonth?: string
  start?: { month: string; amount: number }
  categories: Category[]
  persons?: Person[]
  items: Asset[]
  allCategories: Category[]
  saving: boolean
  saveError: string | null
  onSave: (payload: CreateAssetPayload | UpdateAssetPayload, balance?: { amount: number; month: string }) => void
  onCancel: () => void
}>()

const amount = ref('')
const income = props.kind === 'cash-inflow'
const debt = props.kind === 'liability'
function initial(records: Person[] | undefined, preferred: string | undefined) {
  return records?.find(r => r.id === preferred)?.id ?? (records?.length === 1 ? records[0].id : '')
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
const counts = reactive({
  include_in_current_wealth: props.item?.include_in_current_wealth ?? null,
  include_in_projections: props.item?.include_in_projections ?? null,
})
const countRows = [
  { key: 'include_in_current_wealth', name: 'asset-current-inclusion', label: tr('netWorthLabel') },
  { key: 'include_in_projections', name: 'asset-projection-inclusion', label: tr('projections') },
] as const
const selectedCategory = computed(() => props.categories.find(category => category.id === categoryId.value))
const dialogTitle = computed(() => {
  const create = props.mode === 'create'
  if (debt) return tr(create ? 'createDebt' : 'modifyDebt')
  if (income) return tr(create ? 'addIncomeSource' : 'modifyIncome')
  return tr(create ? 'createAsset' : 'modifyAsset')
})
const ownerId = ref(props.item?.property_id ?? null)
const look = computed(() => itemLooks(props.allCategories))
const owners = computed(() => assetsIn(props.allCategories, props.items))
const owner = computed(() => owners.value.find(({ id }) => id === ownerId.value))
const futureOnly = computed(() => {
  const inclusion = resolveInclusion(counts, selectedCategory.value)
  return !inclusion.effective_include_in_current_wealth && inclusion.effective_include_in_projections
})
const notes = ref(props.mode === 'edit' ? (props.item!.notes ?? '') : '')
const showFrom = ref(props.mode === 'edit' ? (props.item!.show_from ?? '') : '')
const showUntil = ref(props.mode === 'edit' ? (props.item!.show_until ?? '') : '')
const expectedEnd = ref(props.item?.expected_end ?? '')
const isClosed = ref(!!props.item?.closed_at)
const firstMonth = ref(isMonth(props.preferredMonth) ? props.preferredMonth : currentMonth())
const closeMonth = ref(props.item?.closed_at ?? currentMonth())
const validationError = ref<string | null>(null)

const edited = useEdited(() => [
  icon.value, iconColor.value, name.value, categoryId.value, personId.value, amount.value, firstMonth.value, rateInput.value, counts, ownerId.value,
  notes.value, showFrom.value, showUntil.value, expectedEnd.value, isClosed.value, closeMonth.value,
])
const personOptions = computed(() => props.persons ?? [])

watch(() => props.categories, (list) => {
  if (props.mode === 'create' && !categoryId.value) {
    categoryId.value = initial(list, props.preferredCategory)
  }
})

watch(() => props.persons, (list) => {
  if (props.mode === 'create' && !personId.value) {
    personId.value = initial(list, props.preferredPerson)
  }
})

function handleSubmit() {
  if (props.saving) return
  if (!name.value.trim()) {
    validationError.value = tr('nameIsRequired')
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
  const value = parseAmount(amount.value)
  if (value !== null && (!Number.isFinite(value) || !isMonth(firstMonth.value))) {
    validationError.value = tr('enterAValidAmountAndMonth')
    return
  }
  if (props.mode === 'edit' && isClosed.value && !isMonth(closeMonth.value)) {
    validationError.value = tr('closingMonthIsRequiredAndMustBeYYYY')
    return
  }
  if ([showFrom.value, showUntil.value, expectedEnd.value].some(month => month && !isMonth(month))) {
    validationError.value = tr('monthsMustBeYYYYMM')
    return
  }
  if (showFrom.value && showUntil.value && showFrom.value > showUntil.value) {
    validationError.value = tr('monthlyEntryFromMustBeOnOrBefore')
    return
  }
  validationError.value = null
  const payload = {
    ...(icon.value !== (props.item?.icon ?? undefined) && { icon: icon.value ?? null }),
    ...(iconColor.value !== (props.item?.icon_color ?? undefined) && { icon_color: iconColor.value ?? null }),
    ...counts,
    name: name.value.trim(),
    category_id: categoryId.value,
    property_id: ownerId.value,
    projected_yearly_growth: rateInput.value !== null ? rateInput.value / 100 : null,
    notes: notes.value.trim(),
    person_id: personId.value,
    show_from: showFrom.value || null,
    show_until: showUntil.value || null,
    expected_end: debt && expectedEnd.value || null,
  }
  if (props.mode === 'edit') props.onSave({ ...payload, closed_at: isClosed.value ? closeMonth.value : null })
  else props.onSave(payload, value === null ? undefined : { amount: debt ? -Math.abs(value) : value, month: firstMonth.value })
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
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving && !edited" :draggable="false"
  >
    <form id="item-form" v-return-focus class="item-form" novalidate @submit.prevent="handleSubmit">
      <div class="name-pair">
        <IconField v-model="icon" v-model:item-color="iconColor" colored :disabled="saving"
          kind="item" :name="name" :color="selectedCategory?.color" :category="selectedCategory?.name"
          :fallback="selectedCategory?.icon" :section="kind === 'cash-inflow' ? 'income' : kind" />
        <label class="form-field" for="asset-name">{{ $t('name') }}<InputText id="asset-name" v-model="name" :autofocus="hasKeyboard()" autocomplete="off" /></label>
      </div>
      <div class="reference-field">
        <label id="asset-category-label">{{ $t('category') }}</label>
        <Select v-model="categoryId" :placeholder="$t('chooseACategory')" aria-labelledby="asset-category-label" :options="categories" option-label="name" option-value="id" overlay-class="choice-list" scroll-height="var(--list-height)" v-bind="searchable(categories)">
          <template v-if="selectedCategory" #value><ChosenItem :name="selectedCategory.name" :look="categoryLook(selectedCategory)" /></template>
          <template #option="{ option }"><CategoryOption :name="option.name" :category="option" /></template>
        </Select>
        <p v-if="!categories.length" class="form-hint">{{ $t('addACategoryFirst') }}</p>
      </div>
      <div class="reference-field">
        <label id="asset-person-label">{{ $t('person') }}</label>
        <Select v-model="personId" :placeholder="$t('chooseAPerson')" aria-labelledby="asset-person-label" :options="personOptions" option-label="name" option-value="id" />
        <p v-if="!personOptions.length" class="form-hint">{{ $t('addAHouseholdMemberInHouseholdPeopleFirst') }}</p>
      </div>
      <p v-if="income && mode === 'create'" class="form-hint">{{ $t('typeIncomeAmountsInThePlan') }}</p>
      <div v-if="debt" class="form-pair">
        <template v-if="mode === 'create'">
          <label class="form-field">{{ $t('start') }}<input v-model="firstMonth" class="wt-field" type="month" /></label>
          <label class="form-field">{{ $t('owedAtStart') }} {{ $t('optional') }}<input v-model="amount" class="wt-field" type="text" inputmode="decimal" placeholder="0,00" /></label>
        </template>
        <div v-else-if="start" class="form-field">{{ $t('start') }}<p class="form-value">{{ formatMonth(start.month, 'short') }} · {{ formatEur(start.amount) }}</p></div>
        <label class="form-field">{{ $t('expectedEndOptional') }}<input v-model="expectedEnd" class="wt-field" type="month" /></label>
      </div>
      <div v-else-if="!income && mode === 'create'" class="form-pair">
        <label class="form-field">{{ $t('balance') }} {{ $t('optional') }}<input v-model="amount" class="wt-field" type="text" inputmode="decimal" placeholder="0,00" /></label>
        <label class="form-field">{{ $t('month') }}<input v-model="firstMonth" class="wt-field" type="month" /></label>
      </div>
      <div v-if="kind !== 'asset' && owners.length" class="reference-field">
        <label id="item-owner-label">{{ $t('linkedToOptional') }}</label>
        <Select v-model="ownerId" :placeholder="$t('noAsset')" aria-labelledby="item-owner-label" :options="owners" option-label="name" option-value="id" show-clear overlay-class="choice-list" scroll-height="var(--list-height)" v-bind="searchable(owners)">
          <template v-if="owner" #value><ChosenItem :name="owner.name" :look="look(owner)" /></template>
          <template #option="{ option }"><ItemOption :name="option.name" :look="look(option)" /></template>
        </Select>
      </div>
      <NoteField v-model="notes" class="form-field" :label="$t('notesOptional')" />
      <div v-if="kind === 'asset'" class="form-field">
        <label for="asset-rate">{{ $t('annualProjectionRateOptional') }}</label>
        <InputNumber v-model="rateInput" input-id="asset-rate" :min="-100" :max="100" suffix=" %" :min-fraction-digits="0" :max-fraction-digits="4" />
        <p v-if="selectedCategory" class="form-hint">{{ $t('emptyLikeTheCategory', { rate: rateFmt.format(selectedCategory.projected_yearly_growth) }) }}</p>
      </div>
      <template v-if="!income">
        <fieldset class="form-field">
          <legend>{{ $t('countsIn') }}</legend>
          <div v-for="row in countRows" :key="row.key" class="counts-row" role="radiogroup" :aria-label="row.label">
            <span>{{ row.label }}</span>
            <label class="inline-flex"><input v-model="counts[row.key]" type="radio" :name="row.name" :value="null" />{{ $t(selectedCategory?.[row.key] === false ? 'likeTheCategoryNo' : 'likeTheCategoryYes') }}</label>
            <label class="inline-flex"><input v-model="counts[row.key]" type="radio" :name="row.name" :value="true" />{{ $t('yes') }}</label>
            <label class="inline-flex"><input v-model="counts[row.key]" type="radio" :name="row.name" :value="false" />{{ $t('no') }}</label>
          </div>
          <p v-if="futureOnly" class="form-hint">{{ $t('countsFromFirstFutureEntry') }}</p>
        </fieldset>
        <div class="form-pair">
          <label class="form-field">{{ $t('monthlyEntryFromOptional') }}<input id="asset-show-from" v-model="showFrom" class="wt-field" type="month" /></label>
          <label class="form-field">{{ $t('monthlyEntryThroughOptional') }}<input id="asset-show-until" v-model="showUntil" class="wt-field" type="month" /></label>
          <p class="form-hint">{{ $t('theseDatesOnlyControlWhichMonthsShowThis') }}</p>
        </div>
      </template>
      <div v-if="mode === 'edit'" class="form-field">
        <label class="form-check inline-flex"><input v-model="isClosed" type="checkbox" />{{ $t('closed') }}</label>
        <template v-if="isClosed">
          <label for="closing-month">{{ $t('closingMonth') }}</label>
          <input id="closing-month" v-model="closeMonth" type="month" required :aria-invalid="!!validationError && !closeMonth" aria-describedby="closing-help" class="wt-field" />
          <p id="closing-help" class="form-hint">{{ income ? $t('thisItemRemainsActiveThroughTheClosingMonth') : $t('recordAFinalZeroValueForTheClosing') }}</p>
        </template>
      </div>
      <p v-if="validationError || saveError" role="alert">{{ validationError || saveError }}</p>
    </form>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="$t('cancel')" severity="secondary" outlined @click="onCancel" type="button" />
        <Button form="item-form" :label="saving ? $t('saving') : $t('save')" :disabled="saving" type="submit" />
      </div>
    </template>
  </Dialog>
</template>
