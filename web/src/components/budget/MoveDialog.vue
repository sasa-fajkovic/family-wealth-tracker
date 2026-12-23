<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { isActiveItem } from '../../../../server/src/shared/household'
import { deleteMovement, getBudgetMonth, saveMovement } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth } from '../../types/budget'
import { amountInput, budgetMoney, currentMonth, isMonth, today } from '../../utils/budget'
import { inputCents, typedCents } from '../../utils/budgetAmounts'
import { balancePreview, endKey, endLabel, moveFrom, moveTo, withoutMove } from '../../utils/budgetMoves'
import { itemNames } from '../../utils/itemNames'
import ChoiceField from '../ui/ChoiceField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const line = props.data.ledger.find(({ id, source }) => source === 'move' && id === props.action.id)
const old = line && { month, from: endKey(line.from), to: endKey(line.to), amount: line.amount_cents }

const from = ref(old?.from ?? props.action.from ?? '')
const to = ref(old?.to ?? props.action.to ?? '')
const amount = ref(line ? amountInput(line.amount_cents).replace('.', ',') : '')
const date = ref(line?.date ?? (month === currentMonth() ? today() : month + '-01'))
const note = ref(line?.note ?? '')
const category = ref(line?.to.kind === 'spent' ? line.to.id ?? '' : '')

const shown = shallowRef(props.data)
const balances = computed(() => withoutMove(shown.value, old))
watch(() => date.value.slice(0, 7), async (period, _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  if (!isMonth(period)) return
  const next = period === month ? props.data : await getBudgetMonth(period).catch(() => props.data)
  if (current) shown.value = next
})

const itemName = itemNames(props.household)
const kinds = new Set(props.household.categories.filter(({ type }) => type === 'asset' || type === 'liability').map(({ id }) => id))
const kept = computed(() => [
  ...balances.value.pockets.filter(({ id, archived }) => !archived || [old?.from, old?.to].includes('pocket:' + id))
    .map(pocket => ({ value: endKey({ kind: 'pocket', id: pocket.id }), label: `${pocket.name} · ${budgetMoney(pocket.balance_cents)}` })),
  ...props.household.assets
    .filter(asset => kinds.has(asset.category_id) && (isActiveItem(asset, month) || [old?.from, old?.to].includes('wealth:' + asset.id)))
    .map(asset => ({ value: endKey({ kind: 'wealth', id: asset.id }), label: itemName(asset) })),
])
const available = computed(() => ({ value: 'available', label: `${tr('incomeLeft')} · ${budgetMoney(balances.value.totals.left_cents)}` }))
const sources = computed(() => [available.value, ...kept.value, { value: 'existing', label: tr('moneyYouAlreadyHad') }].filter(({ value }) => value !== to.value))
const targets = computed(() => [{ value: 'spent', label: tr('spent') }, available.value, ...kept.value].filter(({ value }) => value !== from.value))
const categories = [{ value: '', label: tr('noCategory') },
  ...props.household.categories.filter(({ type }) => type === 'expense').map(({ id, name }) => ({ value: id, label: name }))]

const cents = computed(() => typedCents(amount.value) ?? 0)
const preview = computed(() => balancePreview(balances.value, { month: date.value.slice(0, 7), from: from.value, to: to.value, amount: cents.value }))
const all = computed(() => preview.value.find(({ key, before }) => key === from.value && key !== 'available' && before > 0)?.before)
const places = computed(() => [from.value, to.value].flatMap(key => {
  if (!key) return []
  const [kind, id] = key.split(':')
  const item = props.household.assets.find(asset => asset.id === id)
  const name = kind === 'pocket' ? balances.value.pockets.find(pocket => pocket.id === id)?.name : item && itemName(item)
  return [{ key, kind, name: id ? name ?? '' : endLabel({ kind: kind === 'spent' ? 'spent' : kind === 'existing' ? 'existing' : 'available' }) }]
}))
const title = computed(() => {
  if (line) return tr('editMove')
  const [source] = places.value
  return to.value === 'spent' && source?.kind === 'pocket' ? tr('spentFrom', { name: source.name }) : tr('moveMoney')
})
const wealth = computed(() => places.value.find(({ kind }) => kind === 'wealth')?.name)

async function save() {
  const amount_cents = inputCents(amount.value)
  if (!amount_cents) throw new Error(tr('enterANonzeroAmount'))
  await saveMovement({ date: date.value, from: moveFrom(from.value), to: moveTo(to.value, category.value), amount_cents, note: note.value.trim() }, line?.id)
  const [source, target] = places.value
  const moved = line ? undefined : tr('movedFromTo', { amount: budgetMoney(amount_cents), from: source.name, to: target.name })
  return { note: moved, movedIn: date.value.slice(0, 7) }
}
const remove = line && (async () => {
  await deleteMovement(line.id)
  return { note: tr('moveDeleted') }
})
</script>

<template>
  <BudgetForm :title="title" :action="line || to === 'spent' ? undefined : $t('move')" :save="save" :remove="remove" @close="$emit('close')">
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" autofocus />
      <button v-if="all" type="button" class="use-all" @click="amount = amountInput(all).replace('.', ',')">{{ $t('useAll', { amount: budgetMoney(all) }) }}</button>
    </div>
    <ChoiceField v-model="from" :label="$t('moveSource')" :options="sources" :placeholder="$t('chooseWhere')" required />
    <ChoiceField v-model="to" :label="$t('moveDestination')" :options="targets" :placeholder="$t('chooseWhere')" required />
    <ChoiceField v-if="to === 'spent'" v-model="category" :label="$t('spentOnOptional')" :options="categories" />
    <div class="form-pair">
      <label>{{ $t('noteOptional') }}<input v-model="note" type="text" maxlength="200" autocomplete="off"></label>
      <label>{{ $t('date') }}<input v-model="date" type="date" required></label>
    </div>
    <div v-if="places.length === 2 && cents" class="move-preview" role="status">
      <strong>{{ budgetMoney(cents) }} <span>{{ places[0].name }} <ArrowRight :size="15" :aria-label="$t('movedTo')" /> {{ places[1].name }}</span></strong>
      <p v-for="row in preview" :key="row.key">
        <span>{{ row.name }}</span>
        <span>{{ budgetMoney(row.before) }} <ArrowRight :size="13" :aria-label="$t('movedTo')" /> <b :class="{ short: row.after < 0 }">{{ budgetMoney(row.after) }}</b></span>
      </p>
      <p v-if="wealth">{{ $t('wealthStaysNamed', { name: wealth }) }}</p>
    </div>
  </BudgetForm>
</template>
