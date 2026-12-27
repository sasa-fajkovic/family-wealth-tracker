<script setup lang="ts">
import { ref } from 'vue'
import { amountInput, budgetMoney } from '../../utils/budget'
import { wholeOnFirstClick } from '../../utils/budgetInput'

defineProps<{ label: string; cents: number; draft?: string; invalid: boolean; changed: boolean }>()
const emit = defineEmits<{ type: [text: string]; leave: []; escape: [field: HTMLElement] }>()
const focused = ref(false)

function blur() {
  focused.value = false
  emit('leave')
}
function escape(event: KeyboardEvent) {
  if (!event.isComposing) emit('escape', event.target as HTMLElement)
}
</script>

<template>
  <label class="amount-cell" :class="{ invalid, changed }">
    <span v-if="!focused">{{ invalid ? draft : budgetMoney(cents) }}</span>
    <input :aria-label="label + ' (€)'" inputmode="decimal" autocomplete="off" :aria-invalid="invalid" :aria-describedby="invalid ? 'plan-status' : undefined" enterkeyhint="next"
      :value="draft ?? amountInput(cents)" v-on="wholeOnFirstClick" @focus="focused = true" @blur="blur"
      @input="emit('type', ($event.target as HTMLInputElement).value)" @keydown.esc.stop.prevent="escape">
  </label>
</template>

<style scoped>
.amount-cell {
  position: relative;
  display: grid;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 2.25rem;
  text-align: right;
  font-size: .92rem;
  font-weight: 620;
  font-variant-numeric: tabular-nums;
  border-radius: .55rem;
  background: var(--paper);
  cursor: text;
}
.amount-cell:hover { background: var(--wt-selected); color: var(--wt-accent); }
.amount-cell span { padding: .3rem .55rem; overflow-wrap: anywhere; }
.amount-cell input { position: absolute; inset: 0; width: 100%; height: 100%; min-width: 0; padding: 0 .55rem; text-align: right; border-radius: inherit; background: transparent; opacity: 0; }
.amount-cell input:focus { opacity: 1; background: var(--wt-surface); color: var(--wt-text); outline: 2px solid var(--wt-accent); }
.changed { outline: 1.5px solid var(--wt-accent); outline-offset: -1px; color: var(--wt-accent); }
.invalid { outline: 2px solid var(--wt-danger); }
@media (max-width: 767px), (pointer: coarse) {
  .amount-cell { min-height: 2.75rem; }
  .amount-cell input { font-size: 1rem; }
}
</style>
