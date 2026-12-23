<script setup lang="ts">
import { ref } from 'vue'
import { ApiError, createPocket, deletePocket, editBudgetMonth, getPocketHistory, updatePocket } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { changeBudgetMonth, openBudgetMonth } from '../../composables/useBudgetMonth'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { tr } from '../../i18n'
import type { IconId } from '../../types'
import type { BudgetMonth, Pocket, PocketRow } from '../../types/budget'
import { amountInput, currentMonth, monthName, today } from '../../utils/budget'
import { inputCents, lineKey } from '../../utils/budgetAmounts'
import IconField from '../ui/IconField.vue'
import NoteField from '../ui/NoteField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'
import UnfilledNote from './UnfilledNote.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ action: BudgetAction; data: BudgetMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const confirm = useDangerConfirm()
const pocket = props.data.pockets.find(({ id }) => id === props.action.id)
const places = [...new Set(props.data.pockets.flatMap(({ kept_in }) => kept_in ?? []))].sort((a, b) => a.localeCompare(b))

const setsAside = pocket && props.data.filled

const name = ref(pocket?.name ?? '')
const icon = ref<IconId | undefined>(pocket?.icon)
const place = ref(pocket?.kept_in ?? '')
const amount = ref(props.action.amount ?? (setsAside ? amountInput(pocket.amount_cents).replace('.', ',') : ''))
const day = ref(String(pocket?.day ?? ''))
const note = ref(pocket?.note ?? '')

function changed<T extends object>(next: T, before: { [K in keyof T]?: T[K] | null }): Partial<T> {
  const keys = Object.keys(next) as (keyof T)[]
  return Object.fromEntries(keys.filter(key => next[key] !== (before[key] ?? null)).map(key => [key, next[key]])) as Partial<T>
}
async function saveLine(row: PocketRow) {
  const line = { amount_cents: inputCents(amount.value), day: Number(day.value) || null, note: note.value.trim() || null }
  const changes = changed(line, row)
  if (!Object.keys(changes).length) return
  const edit = { pocket_id: row.id, ...(!row.amount_cents && { amount_cents: line.amount_cents }), ...changes }
  await changeBudgetMonth(month, revision => editBudgetMonth(month, { revision, pockets: [edit] }))
}
const saved = ({ id }: Pick<Pocket, 'id'>) => ({ key: lineKey('pocket', id) })
async function save() {
  const fields = { name: name.value.trim(), icon: icon.value ?? null, kept_in: place.value.trim() || null }
  if (pocket) {
    const changes = changed(fields, pocket)
    if (Object.keys(changes).length) {
      await updatePocket(pocket.id, changes)
      await openBudgetMonth(month)
    }
    if (setsAside) await saveLine(pocket)
    return saved(pocket)
  }
  const amount_cents = amount.value.trim() ? inputCents(amount.value) : 0
  return saved(await createPocket({
    name: fields.name, icon: icon.value, kept_in: fields.kept_in ?? undefined,
    ...(amount_cents && { starting: { date: month === currentMonth() ? today() : month + '-01', amount_cents } }),
  }))
}

async function discard(id: string) {
  try {
    await deletePocket(id)
  } catch (cause) {
    if (!(cause instanceof ApiError) || cause.status !== 409) throw cause
    await updatePocket(id, { archived: true }).catch(async (locked: unknown) => { throw await laterMoney(id) ?? locked })
  }
}
async function laterMoney(id: string) {
  if (!pocket || pocket.balance_cents) return
  const { lines } = await getPocketHistory(id)
  const months = [...new Set(lines.map(line => line.month).filter(later => later > month))].sort()
  if (months.length) return new Error(tr('pocketUsedLater', { name: pocket.name, months: months.map(monthName).join(', ') }))
}
const remove = pocket && !pocket.archived ? async () => {
  const { id, name } = pocket
  if (!await confirm({ title: tr('removeName', { name }), message: tr('removePocketDetails'), action: tr('remove') })) return false
  await discard(id)
  return { note: tr('nameRemoved', { name }) }
} : undefined
</script>

<template>
  <BudgetForm :title="pocket ? $t('editName', { name: pocket.name }) : $t('newPocket')" :save="save" :remove="remove" @close="$emit('close')">
    <div class="name-pair">
      <IconField v-model="icon" kind="item" section="pocket" :name="name" color="var(--chart-fund)" :item-color="pocket?.icon_color" />
      <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" autofocus :placeholder="$t('eGHolidays')"></label>
    </div>
    <SuggestionField v-model="place" :label="$t('keptInOptional')" :options="places" :placeholder="$t('keptInExample')" />
    <fieldset v-if="setsAside" class="pocket-month">
      <legend>{{ $t('setAsideIn', { month: monthName(month) }) }}</legend>
      <div class="form-pair">
        <AmountField v-model="amount" :label="$t('amount')" />
        <DayField v-model="day" />
      </div>
      <NoteField v-model="note" :label="$t('noteOptional')" />
    </fieldset>
    <template v-if="!pocket">
      <AmountField v-model="amount" :label="$t('alreadySavedOptional')" optional />
      <p class="form-hint">{{ $t('alreadySavedHint') }}</p>
      <UnfilledNote :data="data" />
    </template>
  </BudgetForm>
</template>

<style scoped>
.pocket-month { padding-top: .9rem; border-top: 1px solid var(--wt-surface-border); }
.pocket-month legend { float: left; padding: 0; }
</style>
