<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { deleteDataPoint } from '../../api/client'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { useEdited } from '../../composables/useEdited'
import type { DataPoint } from '../../types'
import { isSupportedMonth } from '../../utils/budget'
import { wholeOnFirstClick } from '../../utils/budgetInput'
import { amountText, formatEur, formatMonth, parseAmount } from '../../utils/format'
import { owed } from '../../utils/debts'
import { hasKeyboard } from '../../utils/keyboard'
import { checkAmount } from '../../utils/numericFields'
import { saveAmount } from '../../composables/useInventory'
import { monthsBetween } from './history'

const props = defineProps<{
  item: { id: string; name: string }
  month: string
  debt: boolean
  value?: number
  entry?: string
  points?: DataPoint[]
  until?: string | null
  several?: boolean
}>()
const emit = defineEmits<{ close: []; saved: [month: string] }>()
const confirmDanger = useDangerConfirm()
const { notifyDataPointsChanged } = useDataRefresh()
const shown = (value: number) => props.debt ? owed(value) : value
const chosen = ref(props.month)
const last = ref(props.month)
watch(chosen, (next, before) => { if (last.value === before || last.value < next) last.value = next })
const taken = computed(() => props.points?.filter(point => point.year_month >= chosen.value && point.year_month <= last.value) ?? [])
const current = computed(() => !props.points ? props.value : last.value === chosen.value ? taken.value[0]?.value : undefined)
const earlier = computed(() => props.points?.filter(point => point.year_month < chosen.value).sort((a, b) => a.year_month.localeCompare(b.year_month)).pop())
const filled = computed(() => amountText(current.value === undefined ? null : shown(current.value)))
const text = ref(filled.value)
watch(filled, (next, before) => { if (text.value === before) text.value = next })
const field = ref<HTMLInputElement>()
watch(text, () => checkAmount(field.value), { flush: 'post' })
const replaced = computed(() => taken.value.filter(point => shown(point.value) !== parseAmount(text.value)))
const typed = useEdited(() => [chosen.value, last.value, text.value === filled.value])
const issue = ref('')
const saving = ref(false)

async function run(action: () => Promise<void>, failure: string) {
  saving.value = true
  try {
    await action()
    emit('close')
  } catch (e) {
    issue.value = e instanceof Error ? e.message : failure
  } finally {
    saving.value = false
  }
}
async function submit() {
  if (saving.value) return
  const value = parseAmount(text.value)
  if (value === null || !Number.isFinite(value)) {
    issue.value = tr('enterAValidAmount')
    return
  }
  if (![chosen.value, last.value].every(isSupportedMonth) || last.value < chosen.value || (props.until && last.value > props.until)) {
    issue.value = tr('enterAValidAmountAndMonth')
    return
  }
  await run(async () => {
    await saveAmount(props.item.id, monthsBetween(chosen.value, last.value), props.debt ? -Math.abs(value) : value)
    emit('saved', last.value)
  }, tr('couldNotSaveYourBalance'))
}
async function remove() {
  const details = { value: formatEur(shown(props.value!)), month: formatMonth(props.month, 'short') }
  if (!await confirmDanger({
    title: tr('deleteNamedEntry', { name: props.item.name }),
    review: tr('deleteEntryReview', details),
    message: tr('deleteEntryDetails', details),
    action: tr('deletePermanently'),
  })) return
  await run(async () => {
    await deleteDataPoint(props.entry!)
    notifyDataPointsChanged()
  }, tr('couldNotDeleteTheEntry'))
}
</script>

<template>
  <Dialog visible modal :draggable="false" :header="item.name" :style="{ width: '26rem' }" :closable="!saving" :dismissable-mask="!saving && !typed" @update:visible="$emit('close')">
    <form id="amount-form" v-return-focus class="amount-popup" @submit.prevent="submit">
      <div v-if="several" class="form-pair">
        <label class="form-field">{{ $t('from') }}<input v-model="chosen" :autofocus="hasKeyboard()" class="wt-field" type="month" required :max="until ?? undefined" /></label>
        <label class="form-field">{{ $t('through') }}<input v-model="last" class="wt-field" type="month" required :min="chosen" :max="until ?? undefined" /></label>
      </div>
      <label v-else-if="points" class="form-field">{{ $t('month') }}<input v-model="chosen" class="wt-field" type="month" required :max="until ?? undefined" /></label>
      <label for="item-amount">{{ $t(debt ? 'amountOwed' : 'amountLabel') }}{{ points ? '' : ' · ' + formatMonth(month) }}</label>
      <input id="item-amount" ref="field" v-model="text" :autofocus="!several && hasKeyboard()" class="wt-field" type="text" inputmode="decimal" placeholder="0,00 €" v-on="wholeOnFirstClick" />
      <button v-if="earlier" class="copy-amount" type="button" @click="text = amountText(shown(earlier.value))">{{ $t('use') }} {{ formatMonth(earlier.year_month, 'short') }} · {{ formatEur(shown(earlier.value)) }}</button>
      <p v-if="replaced.length">{{ replaced.length > 1 ? $t('replacesAmounts', replaced.length) : $t('replacesAmount', { amount: formatEur(shown(replaced[0].value)) }) }}</p>
      <p v-if="issue" role="alert">{{ issue }}</p>
    </form>
    <template #footer>
      <button v-if="entry" type="button" class="delete-entry" :disabled="saving" @click="remove">{{ $t('deleteEntry') }}</button>
      <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="$emit('close')" />
      <Button form="amount-form" :label="$t('save')" :loading="saving" type="submit" />
    </template>
  </Dialog>
</template>

<style scoped>
.delete-entry { margin-right: auto; font-size: .86rem; font-weight: 600; color: var(--wt-danger); }
.delete-entry:hover { text-decoration: underline; }
</style>
