<script setup lang="ts">
import { tr } from '../i18n'
import { ref } from 'vue'
import { Pencil, Trash2 } from '@lucide/vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { amountText, formatMonth, parseAmount } from '../utils/format'
import { currentMonth } from '../utils/budget'
import { saveAmount } from './inventory'
import type { Category, DataPoint } from '../types'
import Glyph from './Glyph.vue'

type Row = DataPoint & {
  assetName: string
  icon?: Category['icon']
  iconColor?: string | null
  personName: string
  categoryName: string
  categoryColor?: string
  kind: Category['type']
  valueFormatted: string
  addedAt: string
  monthLabel: string
}
defineProps<{ groups: { key: string; label: string; rows: Row[] }[] }>()
defineEmits<{ remove: [id: string] }>()
const editing = ref<Row>()
const text = ref('')
const error = ref('')
const saving = ref(false)
const month = currentMonth()

function edit(row: Row) {
  editing.value = row
  text.value = amountText(row.value)
  error.value = ''
}
async function submit() {
  if (saving.value || !editing.value) return
  const value = parseAmount(text.value)
  if (value === null || !Number.isFinite(value)) {
    error.value = tr('enterAValidAmount')
    return
  }
  saving.value = true
  const row = editing.value
  try {
    await saveAmount(row.asset_id, row.year_month, row.kind === 'liability' ? -Math.abs(value) : value)
    editing.value = undefined
  } catch (e) {
    error.value = e instanceof Error ? e.message : tr('couldNotSaveYourBalance')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="history-list">
    <p v-if="!groups.length">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
    <section v-for="group in groups" :key="group.key" class="history-month">
      <h2><RouterLink class="history-month-link" :to="{ path:'/monthly-update', query: { month: group.rows[0].year_month } }"
        :aria-label="$t('updateBalancesFor') + ' ' + formatMonth(group.rows[0].year_month)">{{ group.label }}</RouterLink><small v-if="group.rows[0].year_month > month">{{ $t('plannedLabel') }}</small></h2>
      <div class="wt-card">
        <article v-for="(row, i) of group.rows" :key="row.id" class="history-entry" :title="$t('addedLabel') + ' ' + row.addedAt">
          <div class="history-item">
            <Glyph :icon="row.icon" :index="i" :color="row.categoryColor" :item-color="row.iconColor" :name="row.assetName + ' ' + row.categoryName" :type="row.kind === 'cash-inflow' ? 'income' : row.kind === 'expense' ? 'costs' : row.kind" />
            <div><b>{{ row.assetName }}</b><p>{{ row.categoryName }} · {{ row.personName }}</p><small v-if="row.notes">{{ row.notes }}</small></div>
          </div>
          <button type="button" class="inventory-value" :aria-label="$t('editAmountFor') + ' ' + row.assetName + ' in ' + row.monthLabel" @click="edit(row)">
            <b :class="{ 'is-debt': row.value < 0 }">{{ row.valueFormatted }}</b><Pencil />
          </button>
          <button type="button" class="remove" :title="$t('deleteEntry')" :aria-label="$t('deleteRecordedEntryFor') + ' ' + row.assetName + ' in ' + row.monthLabel" @click="$emit('remove',row.id)"><Trash2 /></button>
        </article>
      </div>
    </section>
    <Dialog v-if="editing" visible :closable="!saving" :dismissable-mask="!saving" @update:visible="editing = undefined" modal :header="editing.assetName" :draggable="false" :style="{width:'25rem'}">
      <form class="amount-popup" id="edit-record" @submit.prevent="submit">
        <label for="record-amount">{{ formatMonth(editing.year_month) }} · {{ editing.personName }}</label>
        <input id="record-amount" v-model="text" autofocus class="wt-field" type="text" inputmode="decimal" @focus="($event.target as HTMLInputElement).select()" />
        <p v-if="editing.kind === 'liability'">{{ $t('debtIsSavedAsANegativeBalance') }}</p>
        <p v-if="error" role="alert">{{ error }}</p>
      </form>
      <template #footer>
        <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="editing = undefined" />
        <Button :label="$t('save')" :loading="saving" type="submit" form="edit-record" />
      </template>
    </Dialog>
  </div>
</template>
