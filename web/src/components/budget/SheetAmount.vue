<script setup lang="ts">
import { tr } from '../../i18n'
import { ref } from 'vue'
import SelectButton from 'primevue/selectbutton'
import { amountInput, budgetMoney } from '../../utils/budget'

const props = defineProps<{
  label: string; cents: number; draft?: string; invalid: boolean; disabled: boolean
  changed: boolean; recurring: boolean; savedMonthOnly: boolean
}>()
const monthOnly = defineModel<boolean>('monthOnly', { default: false })
const scopes = [{ label: tr('carryForward'), value: false }, { label: tr('thisMonthOnly'), value: true }]
const emit = defineEmits<{ change: [value: string | undefined] }>()
const focused = ref(false)
let previousDraft: string | undefined
function focus(event: Event) {
  previousDraft = props.invalid ? undefined : props.draft
  if (!props.changed) monthOnly.value = props.savedMonthOnly
  focused.value = true
  const input = event.target as HTMLInputElement
  input.select()
}
function cancel(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  const input = event.currentTarget as HTMLInputElement
  if (props.draft !== previousDraft) emit('change', previousDraft)
  input.blur()
}
</script>

<template>
  <SelectButton v-if="changed && recurring" v-model="monthOnly" :options="scopes" option-label="label" option-value="value"
    :allow-empty="false" :disabled="disabled" :aria-label="$t('applyAmountFor') + ' ' + label" class="scope wt-soft-select" />
  <label class="cell" :class="{ changed, invalid }">
    <span v-if="!focused">{{ invalid ? draft : budgetMoney(cents) }}</span>
    <input :aria-label="label + ' (€)'" inputmode="decimal" :aria-invalid="invalid" :disabled="disabled"
      :value="draft ?? amountInput(cents).replace('.', ',')" @focus="focus" @blur="focused = false"
      @input="emit('change', ($event.target as HTMLInputElement).value)" @keydown.esc.stop="cancel"
      @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
  </label>
</template>

<style scoped>
.scope { order: 1; flex-basis: 100%; justify-content: flex-end; padding-right: .5rem; }
.cell { position: relative; display: grid; align-items: center; min-width: 0; width: 7.25rem; min-height: 2.25rem; font-weight: 500; text-align: right; border-radius: 4px; background: color-mix(in srgb, var(--wt-hover) 55%, transparent); }
.cell:hover, .changed { background: var(--wt-selected); }
.cell span { padding: .3rem .4rem; overflow-wrap: anywhere; }
.cell input { width: 100%; height: 100%; min-width: 0; position: absolute; inset: 0; padding: 0 .4rem; text-align: right; border-radius: inherit; background: transparent; opacity: 0; }
.cell input:focus { opacity: 1; background: var(--wt-surface); outline: 2px solid var(--wt-accent); }
.invalid { outline: 2px solid var(--wt-danger); }
@media (max-width: 600px) {
  .cell { width: 6.5rem; min-height: 44px; }
  .cell input { font-size: 1rem; }
}
</style>
