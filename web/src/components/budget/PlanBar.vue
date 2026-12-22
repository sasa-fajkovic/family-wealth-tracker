<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Check, CircleCheck } from '@lucide/vue'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import type { BudgetTotals } from '../../types/budget'
import { budgetMoney } from '../../utils/budget'
import { leftState } from '../../utils/budgetAmounts'

const props = defineProps<{ totals: BudgetTotals; edits: BudgetEdits }>()
const { error, status, undo, retry, restore } = props.edits
const state = computed(() => leftState(props.totals))
const undoButton = ref<HTMLButtonElement>()
const keyboard = ref(0)

function measureKeyboard() {
  const { height, offsetTop, scale } = window.visualViewport!
  keyboard.value = scale > 1 ? 0 : Math.max(0, window.innerHeight - height - offsetTop)
}
onMounted(() => {
  window.visualViewport?.addEventListener('resize', measureKeyboard)
  window.visualViewport?.addEventListener('scroll', measureKeyboard)
})
onUnmounted(() => {
  window.visualViewport?.removeEventListener('resize', measureKeyboard)
  window.visualViewport?.removeEventListener('scroll', measureKeyboard)
})
defineExpose({ focusUndo: () => undoButton.value?.focus({ preventScroll: true }) })
</script>

<template>
  <div class="plan-bar" :class="state" :style="{ '--keyboard': keyboard + 'px' }">
    <p class="bar-left">
      <CircleCheck v-if="state === 'done'" aria-hidden="true" />
      <span>{{ state === 'over' ? $t('tooMuchAllocated') : $t('leftToAllocate') }}</span>
      <strong>{{ budgetMoney(totals.left_cents) }}</strong>
    </p>
    <p class="bar-status" role="status">
      <span v-if="status === 'saving'">{{ $t('saving') }}</span>
      <span v-else-if="status === 'error'" class="bar-error">{{ $t('notSaved') }}<small>{{ error }}</small></span>
      <span v-else-if="undo">{{ $t('nameRemoved', { name: undo.name }) }}</span>
      <span v-else-if="status === 'saved'" class="bar-saved"><Check aria-hidden="true" />{{ $t('saved') }}</span>
    </p>
    <button v-if="error" type="button" @mousedown.prevent @click="retry">{{ $t('retry') }}</button>
    <button v-else-if="undo && status !== 'saving'" ref="undoButton" type="button" @mousedown.prevent @click="restore">{{ $t('undo') }}</button>
  </div>
</template>
