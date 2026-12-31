<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Check, ChevronUp, CircleCheck } from '@lucide/vue'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import Glyph from '../../design/Glyph.vue'
import { joined, type PlanLine } from '../../design/plan'
import type { BudgetTotals } from '../../types/budget'
import { budgetMoney, monthName } from '../../utils/budget'
import { leftState, type LineKey } from '../../utils/budgetAmounts'

const props = defineProps<{ month: string; totals?: BudgetTotals; lines: PlanLine[]; edits: BudgetEdits }>()
const emit = defineEmits<{ restored: [key: LineKey] }>()
const { changes, balanced, problem, status, note, undo, recorded, invalid, isGone, changeText, save, discard, restore } = props.edits
const state = computed(() => props.totals ? leftState(props.totals) : 'none')
const idle = computed(() => status.value === 'idle' && !undo.value)
watch(idle, hidden => {
  if (!hidden) document.activeElement?.closest('.plan-row')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
const bar = ref<HTMLElement>()
const listed = ref(false)
const room = ref(0)
watch(status, value => { if (value !== 'draft') listed.value = false })
const saveButton = ref<HTMLButtonElement>()
const statusText = ref<HTMLElement>()
const canSave = computed(() => status.value !== 'saving' && balanced.value && changes.value.length > 0 && !changes.value.some(invalid))

async function bringBack() {
  const key = undo.value!.key
  await restore()
  emit('restored', key)
  await nextTick()
  if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-line="${CSS.escape(key)}"] input`)?.focus()
}
async function finish(step: () => unknown) {
  await step()
  await nextTick()
  if (document.activeElement === document.body) (saveButton.value ?? statusText.value)?.focus({ preventScroll: true })
}
function toggleList() {
  room.value = bar.value!.getBoundingClientRect().top
  listed.value = !listed.value
}
function leaveList(event: MouseEvent) {
  if (!bar.value?.contains(event.target as Node)) listed.value = false
}
function keys(event: KeyboardEvent) {
  if (event.key === 'Escape') listed.value = false
  if (event.isComposing || event.key.toLowerCase() !== 's' || !(event.ctrlKey || event.metaKey) || document.querySelector('.p-dialog-mask')) return
  event.preventDefault()
  if (canSave.value) void finish(save)
}
function measureKeyboard() {
  const { height, offsetTop, scale } = window.visualViewport!
  document.documentElement.style.setProperty('--keyboard', (scale > 1 ? 0 : Math.max(0, window.innerHeight - height - offsetTop)) + 'px')
}
onMounted(() => {
  window.addEventListener('keydown', keys)
  window.addEventListener('click', leaveList)
  window.visualViewport?.addEventListener('resize', measureKeyboard)
  window.visualViewport?.addEventListener('scroll', measureKeyboard)
})
onUnmounted(() => {
  window.removeEventListener('keydown', keys)
  window.removeEventListener('click', leaveList)
  window.visualViewport?.removeEventListener('resize', measureKeyboard)
  window.visualViewport?.removeEventListener('scroll', measureKeyboard)
  document.documentElement.style.removeProperty('--keyboard')
})
</script>

<template>
  <div ref="bar" :class="idle ? 'sr-only' : ['plan-bar', state]">
    <ul v-if="listed" id="plan-changes" class="bar-list" :style="{ '--room': room + 'px' }" :aria-label="$t('unsavedChangesLabel')">
      <li v-for="line in lines" :key="line.key">
        <Glyph :name="line.name" :icon="line.icon" :type="line.type" :color="line.color" :item-color="line.itemColor" />
        <span>{{ line.name }}<small>{{ joined(line.owner, changeText(line.key)) }}</small></span>
        <component :is="isGone(line.key) ? 's' : 'strong'">{{ budgetMoney(isGone(line.key) ? recorded(line.key) : line.cents) }}</component>
      </li>
    </ul>
    <p v-if="totals && !idle" class="bar-left">
      <CircleCheck v-if="state === 'done'" aria-hidden="true" />
      <span><small>{{ monthName(month) }}</small>{{ state === 'over' ? $t('morePlannedThanIncome') : $t('incomeLeft') }}</span>
      <strong>{{ budgetMoney(totals.left_cents) }}</strong>
    </p>
    <p id="plan-status" ref="statusText" class="bar-status" role="status" tabindex="-1">
      <span v-if="status === 'saving'">{{ $t('saving') }}</span>
      <span v-else-if="status === 'error'" class="bar-error">{{ $t('notSaved') }}<small>{{ problem?.text }}</small></span>
      <span v-else-if="status === 'invalid'" class="bar-error">{{ $t('notSaved') }}<small>{{ $t('invalidMoney') }}</small></span>
      <button v-else-if="status === 'draft'" type="button" class="bar-changes" aria-controls="plan-changes" :aria-expanded="listed" @click="toggleList">
        <span>{{ changes.length }} {{ $t(changes.length === 1 ? 'unsavedChange' : 'unsavedChanges') }} <ChevronUp aria-hidden="true" /></span>
        <small v-if="!balanced">{{ $t('youCanSaveAt', { amount: budgetMoney(0) }) }}</small>
      </button>
      <span v-else-if="status === 'saved'" class="bar-saved"><Check aria-hidden="true" />{{ note || $t('saved') }}</span>
    </p>
    <button v-if="problem?.again" type="button" @mousedown.prevent @click="problem.again()">{{ $t('retry') }}</button>
    <div v-if="changes.length" class="bar-actions">
      <button type="button" :disabled="status === 'saving'" @mousedown.prevent @click="finish(discard)">{{ $t('discard') }}</button>
      <button ref="saveButton" type="button" class="bar-save" :disabled="!canSave" @mousedown.prevent @click="finish(save)">{{ $t('save') }}</button>
    </div>
    <button v-else-if="undo && status !== 'saving'" type="button" @mousedown.prevent @click="bringBack">{{ $t('undo') }}</button>
  </div>
</template>
