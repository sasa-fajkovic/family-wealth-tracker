<script setup lang="ts">
import { ref, computed } from 'vue'
import type { Category, CreateCategoryPayload, UpdateCategoryPayload } from '../../types/index'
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

const TYPE_OPTIONS = [
  { value: 'asset', label: 'Asset' },
  { value: 'cash-inflow', label: 'Income' },
  { value: 'liability', label: 'Liability' },
]

const props = defineProps<{
  mode: 'create' | 'edit'
  item?: Category
  preferredKind?: string | null
  existingColors?: string[]
  existingIds?: string[]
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
const categoryType = ref<'asset' | 'cash-inflow' | 'liability'>(
  props.mode === 'edit' ? props.item!.type : props.preferredKind === 'cash-inflow' || props.preferredKind === 'liability' ? props.preferredKind : 'asset'
)
const includeCurrent = ref(props.item?.include_in_current_wealth ?? true)
const includeProjection = ref(props.item?.include_in_projections ?? true)
const validationError = ref<string | null>(null)

const slugPreview = computed(() => props.mode === 'create' ? toSlug(name.value) : props.item!.id)
const slugConflict = computed(() => {
  if (props.mode !== 'create') return false
  const slug = slugPreview.value
  if (!slug) return false
  return (props.existingIds ?? []).includes(slug)
})
const isLiability = computed(() => categoryType.value === 'liability')
const colorHex = computed({
  get: () => color.value.replace('#', ''),
  set: (v: string) => { color.value = '#' + v },
})

function handleSubmit() {
  if (!name.value.trim()) {
    validationError.value = 'Name is required'
    return
  }
  if (rateInput.value === null) {
    validationError.value = 'Annual projection rate is required'
    return
  }
  if (categoryType.value === 'liability' && rateInput.value > 0) {
    validationError.value = 'Liability annual projection rate must be zero or negative'
    return
  }
  if (slugConflict.value) {
    validationError.value = `A category with id '${slugPreview.value}' already exists. Choose a different name.`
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
      include_in_current_wealth: includeCurrent.value,
      include_in_projections: includeProjection.value,
    })
  }
}
</script>

<template>
  <Dialog
    :header="`${mode === 'create' ? 'Add' : 'Edit'} category`"
    :visible="true"
    @update:visible="(v) => !v && onCancel()"
    :style="{ width: '100%', maxWidth: '32rem' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    modal
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
  >
    <div class="mb-3 flex items-end gap-3">
      <IconField v-model="icon" household :disabled="saving"
        kind="category" :name="name" :color="color"
        :section="categoryType === 'cash-inflow' ? 'income' : categoryType" />
      <div class="min-w-0 flex-1">
        <label for="category-name" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Name</label>
        <InputText id="category-name" :autofocus="true" @keydown.enter.prevent="!saving && handleSubmit()" v-model="name" class="w-full" />
      </div>
    </div>
    <div v-if="slugConflict" class="mb-3">
      <label for="category-slug" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">ID (slug) — read only</label>
      <input id="category-slug" type="text" :value="slugPreview" readonly class="wt-field w-full cursor-not-allowed" />
      <p v-if="slugConflict" class="text-xs text-red-600 mt-1">A category with id '{{ slugPreview }}' already exists.</p>
    </div>
    <div class="mb-3">
      <label id="category-type-label" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Type</label>
      <Select v-model="categoryType" aria-labelledby="category-type-label" :options="TYPE_OPTIONS" option-label="label" option-value="value" class="w-full" />
    </div>

    <div class="mb-4">
      <label class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Color</label>
      <div class="flex items-center gap-3">
        <ColorPicker v-model="colorHex" format="hex" />
        <div class="house-swatches">
          <button v-for="swatch in PALETTE.slice(0,8)" :key="swatch" type="button" :aria-label="'Choose color ' + swatch" :aria-pressed="color === swatch" :style="{background:swatch}" @click="color = swatch" />
        </div>
        <span class="text-sm font-medium text-gray-500 dark:text-zinc-400">{{ color }}</span>
      </div>
    </div>
    <button v-if="categoryType !== 'cash-inflow'" type="button" class="more-fields" :aria-expanded="more" @click="more = !more">
      {{ more ? 'Hide details' : 'Growth and totals' }}<i :class="more ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" />
    </button>
    <div v-show="more">
    <div v-if="categoryType !== 'cash-inflow'" class="mb-3">
      <label for="category-rate" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Annual projection rate (%)</label>
      <InputNumber v-model="rateInput" input-id="category-rate" suffix=" %" :min-fraction-digits="0" :max-fraction-digits="4" :max="isLiability ? 0 : undefined" class="w-full" placeholder="e.g. 8" />
      <p class="mt-1 text-xs text-gray-500 dark:text-zinc-400">An assumed annual rate for future balances, not a measured return. Items inherit it unless overridden.</p>
      <p v-if="isLiability" class="mt-1 text-xs text-gray-500 dark:text-zinc-400">Zero keeps the projected debt balance unchanged; a negative rate assumes it shrinks annually. This does not record repayments or income.</p>
    </div>
    <fieldset v-if="categoryType !== 'cash-inflow'" class="mb-4 space-y-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-700">
      <legend class="px-1 text-xs font-semibold text-gray-600 dark:text-zinc-300">Inclusion defaults</legend>
      <div class="flex items-center gap-3"><ToggleSwitch v-model="includeCurrent" input-id="category-include-current" /><label for="category-include-current" class="inline-flex min-h-11 items-center text-sm">Include in current wealth</label></div>
      <div class="flex items-center gap-3"><ToggleSwitch v-model="includeProjection" input-id="category-include-projections" /><label for="category-include-projections" class="inline-flex min-h-11 items-center text-sm">Include in projections</label></div>
      <p class="m-0 text-xs text-gray-500 dark:text-zinc-400">Current wealth inclusion also applies to historical wealth totals. Item overrides take precedence; recorded entries remain accessible.</p>
      <p v-if="!includeCurrent && includeProjection" class="m-0 text-xs text-gray-500 dark:text-zinc-400">Starts projections at the first entry after the current month. Earlier estimates are excluded; no future entry means no projected contribution.</p>
    </fieldset>
    <p v-else class="mb-4 text-xs text-gray-500 dark:text-zinc-400">Income is tracked separately on the Income page.</p>
    </div>
    <p v-if="validationError" class="text-xs text-red-600 mt-2">{{ validationError }}</p>
    <p v-if="saveError" class="text-xs text-red-600 mt-2">{{ saveError }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button label="Cancel" severity="secondary" outlined @click="onCancel" type="button" />
        <Button :label="saving ? 'Saving…' : 'Save'" :disabled="saving || slugConflict" @click="handleSubmit" type="button" />
      </div>
    </template>
  </Dialog>
</template>
