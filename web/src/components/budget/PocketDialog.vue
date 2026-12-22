<script setup lang="ts">
import { ref } from 'vue'
import { ApiError, createPocket, deletePocket, getPocketHistory, updatePocket } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { tr } from '../../i18n'
import type { IconId } from '../../types'
import type { BudgetMonth, Pocket } from '../../types/budget'
import { currentMonth, monthName, today } from '../../utils/budget'
import { inputCents, lineKey } from '../../utils/budgetAmounts'
import IconField from '../ui/IconField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import UnfilledNote from './UnfilledNote.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ action: BudgetAction; data: BudgetMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const confirm = useDangerConfirm()
const pocket = props.data.pockets.find(({ id }) => id === props.action.id)
const places = [...new Set(props.data.pockets.flatMap(({ kept_in }) => kept_in ?? []))].sort((a, b) => a.localeCompare(b))

const name = ref(pocket?.name ?? '')
const icon = ref<IconId | undefined>(pocket?.icon)
const place = ref(pocket?.kept_in ?? '')
const amount = ref('')

const saved = ({ id }: Pick<Pocket, 'id'>) => ({ key: lineKey('pocket', id) })
async function save() {
  const fields = { name: name.value.trim(), icon: icon.value, kept_in: place.value.trim() }
  if (pocket) return saved(await updatePocket(pocket.id, { ...fields, icon: fields.icon ?? null, kept_in: fields.kept_in || null }))
  const amount_cents = amount.value.trim() ? inputCents(amount.value) : 0
  return saved(await createPocket({
    ...fields, kept_in: fields.kept_in || undefined,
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
const remove = pocket && (async () => {
  const { id, name } = pocket
  if (!await confirm({ title: tr('removeName', { name }), message: tr('removePocketDetails'), action: tr('remove') })) return false
  await discard(id)
  return { note: tr('nameRemoved', { name }) }
})
</script>

<template>
  <BudgetForm :title="pocket ? $t('editName', { name: pocket.name }) : $t('newPocket')" :save="save" :remove="remove" @close="$emit('close')">
    <div class="name-pair">
      <IconField v-model="icon" kind="item" section="pocket" :name="name" color="var(--chart-fund)" />
      <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" autofocus :placeholder="$t('eGHolidays')"></label>
    </div>
    <SuggestionField v-model="place" :label="$t('keptInOptional')" :options="places" :placeholder="$t('keptInExample')" />
    <template v-if="!pocket">
      <AmountField v-model="amount" :label="$t('alreadySavedOptional')" optional />
      <p class="form-hint">{{ $t('alreadySavedHint') }}</p>
      <UnfilledNote :data="data" />
    </template>
  </BudgetForm>
</template>
