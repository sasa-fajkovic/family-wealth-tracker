<script setup lang="ts">
import { itemLabels } from '../../utils/itemLabels'
import { tr } from '../../i18n'
import { ref, computed, watch } from 'vue'
import { itemRole, roleOptions, type ItemRole } from '../../../../server/src/shared/itemRoles'
import type { Category, CreateCategoryPayload, UpdateCategoryPayload } from '../../types/index'
import { categoryOptions } from './householdCategories'
import IconField from '../ui/IconField.vue'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import InputNumber from 'primevue/inputnumber'
import ColorPicker from 'primevue/colorpicker'
import Select from 'primevue/select'
import Button from 'primevue/button'
import ToggleSwitch from 'primevue/toggleswitch'

function toSlug(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

const props = defineProps<{
  mode: 'create' | 'edit'
  item?: Category
  preferredKind?: string | null
  existingColors?: string[]
  existingCategories?: Category[]
  saving: boolean
  saveError: string | null
  onSave: (payload: CreateCategoryPayload | UpdateCategoryPayload) => void
  onCancel: () => void
}>()

const PALETTE = [
  '#6366f1','#f43f5e','#10b981','#f59e0b','#3b82f6','#8b5cf6',
  '#ec4899','#14b8a6','#f97316','#06b6d4','#84cc16','#a855f7',
  '#22c55e','#ef4444','#0ea5e9','#d946ef','#fb923c','#4ade80',
  '#60a5fa','#e879f9','#34d399','#fbbf24','#818cf8','#fb7185',
]

function pickUniqueColor(): string {
  const used = new Set((props.existingColors ?? []).map(c => c.toLowerCase()))
  const available = PALETTE.filter(c => !used.has(c.toLowerCase()))
  const pool = available.length > 0 ? available : PALETTE
  return pool[Math.floor(Math.random() * pool.length)]
}

const more = ref(false)
const icon = ref(props.item?.icon ?? undefined)
const name = ref(props.mode === 'edit' ? props.item!.name : '')
const rateInput = ref<number | null>(
  props.mode === 'edit' ? props.item!.projected_yearly_growth * 100 : 0
)
const color = ref(props.mode === 'edit' ? props.item!.color : pickUniqueColor())
const categoryType = ref<Category['type']>(
  props.mode === 'edit' ? props.item!.type : props.preferredKind === 'expense' || props.preferredKind === 'cash-inflow' || props.preferredKind === 'liability' ? props.preferredKind : 'asset'
)
const role = ref<ItemRole | undefined>(props.item && itemRole(props.item))
const labelChoice = computed({
  get: () => role.value ?? itemRole({ name: name.value, type: categoryType.value }),
  set: (value: ItemRole) => { role.value = value },
})
const labels = computed(() => roleOptions[categoryType.value].map(value => ({ value, label: itemLabels[value] })))
watch(categoryType, type => {
  role.value = undefined
  if (type !== 'asset') rateInput.value = 0
})
const includeCurrent = ref(props.item?.include_in_current_wealth ?? true)
const includeProjection = ref(props.item?.include_in_projections ?? true)
const validationError = ref<string | null>(null)

const slugPreview = computed(() => props.mode === 'create' ? toSlug(name.value) : props.item!.id)
const slugConflict = computed(() => {
  if (props.mode !== 'create') return false
  const slug = slugPreview.value
  if (!slug) return false
  return props.existingCategories?.some(c => c.type === categoryType.value && (c.id === slug || c.name.toLowerCase() === name.value.trim().toLowerCase())) ?? false
})
const isLiability = computed(() => categoryType.value === 'liability')
const colorHex = computed({
  get: () => color.value.replace('#', ''),
  set: (v: string) => { color.value = '#' + v },
})

function handleSubmit() {
  if (!name.value.trim()) {
    validationError.value = tr('nameIsRequired')
    return
  }
  if (rateInput.value === null) {
    validationError.value = tr('annualProjectionRateIsRequired')
    return
  }
  if (categoryType.value === 'liability' && rateInput.value > 0) {
    validationError.value = tr('liabilityAnnualProjectionRateMustBeZeroOr')
    return
  }
  if (slugConflict.value) {
    validationError.value = tr('duplicateCategoryId', { id: slugPreview.value })
    return
  }
  validationError.value = null
  const iconChange = icon.value === (props.item?.icon ?? undefined) ? {} : { icon: icon.value ?? null }
  const storedRate = rateInput.value / 100
  if (props.mode === 'create') {
    props.onSave({
      ...iconChange,
      name: name.value.trim(),
      projected_yearly_growth: storedRate,
      color: color.value,
      type: categoryType.value,
      item_role: labelChoice.value,
      include_in_current_wealth: includeCurrent.value,
      include_in_projections: includeProjection.value,
    })
  } else {
    props.onSave({
      ...iconChange,
      name: name.value.trim(),
      projected_yearly_growth: storedRate,
      color: color.value,
      type: categoryType.value,
      item_role: labelChoice.value,
      include_in_current_wealth: includeCurrent.value,
      include_in_projections: includeProjection.value,
    })
  }
}
</script>

<template>
  <Dialog
    :header="mode === 'create' ? $t('addCategoryLabel') : $t('editCategory')"
    :visible="true"
    @update:visible="(v) => !v && onCancel()"
    :style="{ width: '100%', maxWidth: '32rem' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    modal
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
  >
    <fieldset class="mb-4" :disabled="saving">
      <legend class="mb-1 text-xs font-medium text-gray-500 dark:text-zinc-400">{{ $t('type') }}</legend>
      <div class="category-choices">
        <label v-for="option in categoryOptions" :key="option.value">
          <input v-model="categoryType" type="radio" name="type-category" :value="option.value" required />
          {{ option.label }}
        </label>
      </div>
    </fieldset>
    <div class="mb-3 flex items-end gap-3">
      <IconField v-model="icon" household :disabled="saving"
        kind="category" :name="name" :color="color"
        :section="categoryType === 'cash-inflow' ? 'income' : categoryType === 'expense' ? 'costs' : categoryType" />
      <div class="min-w-0 flex-1">
        <label for="category-name" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('categoryName') }}</label>
        <InputText id="category-name" :autofocus="true" @keydown.enter.prevent="!saving && handleSubmit()" v-model="name" class="w-full" />
      </div>
    </div>
    <div v-if="slugConflict" class="mb-3">
      <label for="category-slug" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('idSlugReadOnly') }}</label>
      <input id="category-slug" type="text" :value="slugPreview" readonly class="wt-field w-full cursor-not-allowed" />
      <p v-if="slugConflict" class="text-xs text-red-600 mt-1">{{ $t('aCategoryWithId') }}{{ slugPreview }}{{ $t('alreadyExists') }}</p>
    </div>
    <div v-if="labels.length > 1" class="mb-3">
      <label id="item-name-label" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('itemLabel') }}</label>
      <Select v-model="labelChoice" aria-labelledby="item-name-label" :options="labels" option-label="label" option-value="value" class="w-full" />
      <p v-if="labelChoice === 'property'" class="mt-1 text-xs">{{ $t('youCanLinkDebtsIncomeAndExpensesTo') }}</p>
    </div>
    <div class="mb-4">
      <label class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('color') }}</label>
      <div class="flex items-center gap-3">
        <ColorPicker v-model="colorHex" format="hex" />
        <div class="house-swatches">
          <button v-for="swatch in PALETTE.slice(0,8)" :key="swatch" type="button" :aria-label="$t('chooseColor') + ' ' + swatch" :aria-pressed="color === swatch" :style="{background:swatch}" @click="color = swatch" />
        </div>
        <span class="text-sm font-medium text-gray-500 dark:text-zinc-400">{{ color }}</span>
      </div>
    </div>
    <button v-if="categoryType === 'asset' || categoryType === 'liability'" type="button" class="more-fields" :aria-expanded="more" @click="more = !more">
      {{ more ? $t('hideDetails') : isLiability ? $t('totals') : $t('growthAndTotals') }}<i :class="more ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" />
    </button>
    <div v-if="categoryType === 'asset' || categoryType === 'liability'" v-show="more">
    <div v-if="categoryType === 'asset'" class="mb-3">
      <label for="category-rate" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('annualProjectionRate') }}</label>
      <InputNumber v-model="rateInput" input-id="category-rate" suffix=" %" :min-fraction-digits="0" :max-fraction-digits="4" :min="-100" :max="100" class="w-full" :placeholder="$t('eG8')" />
      <p class="mt-1 text-xs text-gray-500 dark:text-zinc-400">{{ $t('anAssumedAnnualRateForFutureBalancesNot') }}</p>
    </div>
    <fieldset class="mb-4 space-y-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-700">
      <legend class="px-1 text-xs font-semibold text-gray-600 dark:text-zinc-300">{{ $t('inclusionDefaults') }}</legend>
      <div class="flex items-center gap-3"><ToggleSwitch v-model="includeCurrent" input-id="category-include-current" /><label for="category-include-current" class="inline-flex min-h-11 items-center text-sm">{{ $t('includeInCurrentWealth') }}</label></div>
      <div class="flex items-center gap-3"><ToggleSwitch v-model="includeProjection" input-id="category-include-projections" /><label for="category-include-projections" class="inline-flex min-h-11 items-center text-sm">{{ $t('includeInProjections') }}</label></div>
      <p class="m-0 text-xs text-gray-500 dark:text-zinc-400">{{ $t('currentWealthInclusionAlsoAppliesToHistoricalWealth') }}</p>
      <p v-if="!includeCurrent && includeProjection" class="m-0 text-xs text-gray-500 dark:text-zinc-400">{{ $t('startsProjectionsAtTheFirstEntryAfterThe') }}</p>
    </fieldset>
    </div>
    <p v-if="validationError" class="text-xs text-red-600 mt-2">{{ validationError }}</p>
    <p v-if="saveError" class="text-xs text-red-600 mt-2">{{ saveError }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="$t('cancel')" severity="secondary" outlined @click="onCancel" type="button" />
        <Button :label="saving ? $t('saving') : $t('save')" :disabled="saving || slugConflict" @click="handleSubmit" type="button" />
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.category-choices { display: grid; grid-template-columns: repeat(2, 1fr); gap: .35rem; }
.category-choices label {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: .35rem;
  min-height: 2.65rem;
  font-size: .875rem;
  border-radius: .75rem;
  border: 1px solid var(--wt-surface-border);
  cursor: pointer;
}
.category-choices input { margin: 0; accent-color: var(--wt-action); }
.category-choices label:hover { background: var(--wt-hover); }
.category-choices label:has(:checked) {
  color: var(--wt-accent);
  background: var(--wt-selected);
  border-color: currentColor;
  font-weight: 600;
}
.category-choices label:has(:focus-visible) { outline: 2px solid var(--wt-accent); outline-offset: 2px; }
</style>
