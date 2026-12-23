<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed, watch } from 'vue'
import { itemRole } from '../../../../server/src/shared/itemRoles'
import type { Category, CreateCategoryPayload, UpdateCategoryPayload } from '../../types/index'
import { categoryOptions } from './householdCategories'
import { palette } from '../../utils/palette'
import IconField from '../ui/IconField.vue'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import InputNumber from 'primevue/inputnumber'
import ColorPicker from 'primevue/colorpicker'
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

function pickUniqueColor(): string {
  const used = new Set((props.existingColors ?? []).map(c => c.toLowerCase()))
  const available = palette.filter(c => !used.has(c.toLowerCase()))
  const pool = available.length > 0 ? available : palette
  return pool[Math.floor(Math.random() * pool.length)]
}

const icon = ref(props.item?.icon ?? undefined)
const name = ref(props.mode === 'edit' ? props.item!.name : '')
const rateInput = ref<number | null>(
  props.mode === 'edit' ? props.item!.projected_yearly_growth * 100 : 0
)
const color = ref(props.mode === 'edit' ? props.item!.color : pickUniqueColor())
const categoryType = ref<Category['type']>(
  props.mode === 'edit' ? props.item!.type : props.preferredKind === 'expense' || props.preferredKind === 'cash-inflow' || props.preferredKind === 'liability' ? props.preferredKind : 'asset'
)
const chosen = ref(props.item && itemRole(props.item) === 'property')
const property = computed({
  get: () => categoryType.value === 'asset' && (chosen.value ?? itemRole({ name: name.value, type: 'asset' }) === 'property'),
  set: (value: boolean) => { chosen.value = value },
})
watch(categoryType, type => {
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
const counted = computed(() => categoryType.value === 'asset' || categoryType.value === 'liability')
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
  props.onSave({
    ...(icon.value !== (props.item?.icon ?? undefined) && { icon: icon.value ?? null }),
    name: name.value.trim(),
    projected_yearly_growth: rateInput.value / 100,
    color: color.value,
    type: categoryType.value,
    item_role: property.value ? 'property' : 'name',
    include_in_current_wealth: includeCurrent.value,
    include_in_projections: includeProjection.value,
  })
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
    <form id="category-form" v-return-focus class="item-form" novalidate @submit.prevent="handleSubmit">
      <fieldset class="form-field" :disabled="saving">
        <legend>{{ $t('type') }}</legend>
        <div class="category-choices">
          <label v-for="option in categoryOptions" :key="option.value">
            <input v-model="categoryType" type="radio" name="type-category" :value="option.value" required />
            {{ option.label }}
          </label>
        </div>
      </fieldset>
      <div class="name-pair">
        <IconField v-model="icon" :disabled="saving"
          kind="category" :name="name" :color="color"
          :section="categoryType === 'cash-inflow' ? 'income' : categoryType === 'expense' ? 'costs' : categoryType" />
        <label class="form-field" for="category-name">{{ $t('categoryName') }}<InputText id="category-name" v-model="name" autofocus autocomplete="off" /></label>
      </div>
      <label v-if="slugConflict" class="form-field" for="category-slug">{{ $t('idSlugReadOnly') }}
        <input id="category-slug" type="text" :value="slugPreview" readonly class="wt-field cursor-not-allowed" />
        <span role="alert">{{ $t('aCategoryWithId') }}{{ slugPreview }}{{ $t('alreadyExists') }}</span>
      </label>
      <div class="form-field">
        <span>{{ $t('color') }}</span>
        <div class="flex items-center gap-3">
          <ColorPicker v-model="colorHex" format="hex" />
          <div class="house-swatches">
            <button v-for="swatch in palette.slice(0,8)" :key="swatch" type="button" :aria-label="$t('chooseColor') + ' ' + swatch" :aria-pressed="color === swatch" :style="{background:swatch}" @click="color = swatch" />
          </div>
          <span class="form-hint">{{ color }}</span>
        </div>
      </div>
      <label v-if="categoryType === 'asset'" class="form-switch inline-flex" for="category-property">
        <ToggleSwitch v-model="property" input-id="category-property" />
        <span>{{ $t('propertySwitch') }}<small class="form-hint">{{ $t('propertySwitchHelp') }}</small></span>
      </label>
      <div v-if="categoryType === 'asset'" class="form-field">
        <label for="category-rate">{{ $t('annualProjectionRate') }}</label>
        <InputNumber v-model="rateInput" input-id="category-rate" suffix=" %" :min-fraction-digits="0" :max-fraction-digits="4" :min="-100" :max="100" />
        <p class="form-hint">{{ $t('anAssumedAnnualRateForFutureBalancesNot') }}</p>
      </div>
      <fieldset v-if="counted" class="form-field">
        <legend>{{ $t('countsIn') }}</legend>
        <label class="form-switch inline-flex" for="category-include-current"><ToggleSwitch v-model="includeCurrent" input-id="category-include-current" />{{ $t('netWorthLabel') }}</label>
        <label class="form-switch inline-flex" for="category-include-projections"><ToggleSwitch v-model="includeProjection" input-id="category-include-projections" />{{ $t('projections') }}</label>
        <p class="form-hint">{{ $t('countsForAllItems') }}<template v-if="!includeCurrent && includeProjection"> {{ $t('countsFromFirstFutureEntry') }}</template></p>
      </fieldset>
      <p v-if="validationError || saveError" role="alert">{{ validationError || saveError }}</p>
    </form>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="$t('cancel')" severity="secondary" outlined @click="onCancel" type="button" />
        <Button form="category-form" :label="saving ? $t('saving') : $t('save')" :disabled="saving || slugConflict" type="submit" />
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
