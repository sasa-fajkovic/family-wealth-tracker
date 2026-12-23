<script setup lang="ts">
import { tr } from '../../i18n'
import { ref } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { deleteDataPoint } from '../../api/client'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { amountText, formatEur, formatMonth, parseAmount } from '../../utils/format'
import { owed } from '../../utils/debts'
import { saveAmount } from '../inventory'

const props = defineProps<{
  item: { id: string; name: string }
  month: string
  debt: boolean
  value: number | null
  earlier?: { year_month: string; value: number } | null
  entry?: string
}>()
const emit = defineEmits<{ close: [] }>()
const confirmDanger = useDangerConfirm()
const { notifyDataPointsChanged } = useDataRefresh()
const shown = (value: number) => props.debt ? owed(value) : value
const text = ref(amountText(props.value === null ? null : shown(props.value)))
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
  await run(() => saveAmount(props.item.id, props.month, props.debt ? -Math.abs(value) : value), tr('couldNotSaveYourBalance'))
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
  <Dialog visible modal :draggable="false" :header="item.name" :style="{ width: '26rem' }" :closable="!saving" :dismissable-mask="!saving" @update:visible="$emit('close')">
    <form id="amount-form" v-return-focus class="amount-popup" @submit.prevent="submit">
      <label for="item-amount">{{ $t(debt ? 'amountOwed' : 'amountLabel') }} · {{ formatMonth(month) }}</label>
      <input id="item-amount" v-model="text" autofocus class="wt-field" type="text" inputmode="decimal" placeholder="0,00 €" @focus="($event.target as HTMLInputElement).select()" />
      <button v-if="earlier" class="copy-amount" type="button" @click="text = amountText(shown(earlier.value))">{{ $t('use') }} {{ formatMonth(earlier.year_month, 'short') }} · {{ formatEur(shown(earlier.value)) }}</button>
      <p v-if="issue" role="alert">{{ issue }}</p>
    </form>
    <template #footer>
      <button v-if="entry" type="button" class="delete-entry" :disabled="saving" @click="remove">{{ $t('deleteEntry') }}</button>
      <slot />
      <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="$emit('close')" />
      <Button form="amount-form" :label="$t('save')" :loading="saving" type="submit" />
    </template>
  </Dialog>
</template>

<style scoped>
.delete-entry { margin-right: auto; font-size: .86rem; font-weight: 600; color: var(--wt-danger); }
.delete-entry:hover { text-decoration: underline; }
</style>
