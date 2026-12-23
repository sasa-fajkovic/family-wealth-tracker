<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { Check, CircleCheck } from '@lucide/vue'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import type { BudgetTotals } from '../../types/budget'
import { budgetMoney, monthName } from '../../utils/budget'
import { leftState, type LineKey } from '../../utils/budgetAmounts'

const props = defineProps<{ month: string; totals?: BudgetTotals; edits: BudgetEdits }>()
const emit = defineEmits<{ restored: [key: LineKey] }>()
const { error, status, note, undo, retry, restore } = props.edits
const state = computed(() => props.totals ? leftState(props.totals) : 'none')
const undoButton = ref<HTMLButtonElement>()

async function bringBack() {
  const key = undo.value!.key
  await restore()
  emit('restored', key)
  await nextTick()
  if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-line="${CSS.escape(key)}"] input`)?.focus()
}
function measureKeyboard() {
  const { height, offsetTop, scale } = window.visualViewport!
  document.documentElement.style.setProperty('--keyboard', (scale > 1 ? 0 : Math.max(0, window.innerHeight - height - offsetTop)) + 'px')
}
onMounted(() => {
  window.visualViewport?.addEventListener('resize', measureKeyboard)
  window.visualViewport?.addEventListener('scroll', measureKeyboard)
})
onUnmounted(() => {
  window.visualViewport?.removeEventListener('resize', measureKeyboard)
  window.visualViewport?.removeEventListener('scroll', measureKeyboard)
  document.documentElement.style.removeProperty('--keyboard')
})
defineExpose({ focusUndo: () => undoButton.value?.focus({ preventScroll: true }) })
</script>

<template>
  <div class="plan-bar" :class="state">
    <p v-if="totals" class="bar-left">
      <CircleCheck v-if="state === 'done'" aria-hidden="true" />
      <span><small>{{ monthName(month) }}</small>{{ state === 'over' ? $t('morePlannedThanIncome') : $t('incomeLeft') }}</span>
      <strong>{{ budgetMoney(totals.left_cents) }}</strong>
    </p>
    <p id="plan-status" class="bar-status" role="status">
      <span v-if="status === 'saving'">{{ $t('saving') }}</span>
      <span v-else-if="status === 'error'" class="bar-error">{{ $t('notSaved') }}<small>{{ error }}</small></span>
      <span v-else-if="status === 'invalid'" class="bar-error">{{ $t('notSaved') }}<small>{{ $t('invalidMoney') }}</small></span>
      <span v-else-if="status === 'draft'">{{ $t('notSavedYet') }}</span>
      <span v-else-if="status === 'saved'" class="bar-saved"><Check aria-hidden="true" />{{ note || $t('saved') }}</span>
    </p>
    <button v-if="error" type="button" @mousedown.prevent @click="retry">{{ $t('retry') }}</button>
    <button v-else-if="undo && status !== 'saving'" ref="undoButton" type="button" @mousedown.prevent @click="bringBack">{{ $t('undo') }}</button>
  </div>
</template>
