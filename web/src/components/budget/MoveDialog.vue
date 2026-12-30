<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { deleteMovement, getBudgetMonth, getHouseholdMonth, saveMovement } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { joined } from '../../design/plan'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth, LedgerEnd } from '../../types/budget'
import { amountInput, budgetMoney, currentMonth, isMonth, today } from '../../utils/budget'
import { inputCents, typedCents } from '../../utils/budgetAmounts'
import { balancePreview, endKey, endLabel, itemPlaces, moveFrom, moveTo, withoutMove } from '../../utils/budgetMoves'
import { hasKeyboard } from '../../utils/keyboard'
import CategoryOption from '../ui/CategoryOption.vue'
import ChoiceField from '../ui/ChoiceField.vue'
import NoteField from '../ui/NoteField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { notifyDataPointsChanged } = useDataRefresh()
const { month } = props.data
const paying = !!props.action.pay
const line = props.data.ledger.find(({ id, source }) => source === 'move' && id === props.action.id)
const old = line && { month, from: endKey(line.from), to: endKey(line.to), amount: line.amount_cents }

const from = ref(old?.from ?? props.action.from ?? '')
const to = ref(old?.to ?? props.action.to ?? '')
const amount = ref(line ? amountInput(line.amount_cents) : '')
const date = ref(line?.date ?? (month === currentMonth() ? today() : month + '-01'))
const note = ref(line?.note ?? '')
const category = ref(line?.to.kind === 'spent' ? line.to.id ?? '' : '')

const shown = shallowRef({ data: props.data, household: props.household })
const balances = computed(() => withoutMove(shown.value.data, old))
watch(() => date.value.slice(0, 7), async (period, _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  if (!isMonth(period)) return
  const next = period === month ? props : await Promise.all([getBudgetMonth(period).load(), getHouseholdMonth(period).load()])
    .then(([data, household]) => ({ data, household }), () => props)
  if (current) shown.value = { data: next.data, household: next.household }
})

const matching = computed(() => shown.value.data.month === date.value.slice(0, 7))
const withBalance = (name: string, cents: number) => matching.value ? `${name} · ${budgetMoney(cents)}` : name
const pockets = computed(() => balances.value.pockets
  .filter(({ id, archived }) => !archived || [old?.from, old?.to].includes('pocket:' + id))
  .map(({ id, name, balance_cents }) => ({ value: endKey({ kind: 'pocket', id }), name, label: withBalance(name, balance_cents), group: tr('pockets') })))
const archived = props.data.pockets.find(({ id, archived }) => archived && [old?.from, old?.to].includes('pocket:' + id))
const isItem = (end?: LedgerEnd) => end?.kind === 'wealth' && !!end.id
const uncounted = !!line && !line.booked && (isItem(line.from) || isItem(line.to))
const places = computed(() => itemPlaces(shown.value.household))
const liabilities = new Set(props.household.categories.filter(({ type }) => type === 'liability').map(({ id }) => id))
const debts = new Set(props.household.assets.filter(({ category_id }) => liabilities.has(category_id)).map(({ id }) => id))
const items = computed(() => {
  const listed = places.value.map(place => ({ ...place, label: line ? place.name : withBalance(place.name, place.cents) }))
  const past = [line?.from, line?.to].flatMap(end => end && isItem(end) && !listed.some(({ value }) => value === endKey(end))
    ? [{ value: endKey(end), name: endLabel(end), label: endLabel(end), cents: 0, debt: debts.has(end.id!) }] : [])
  return [...listed, ...past].sort((a, b) => Number(a.debt) - Number(b.debt)).map(item => ({ ...item, group: tr(item.debt ? 'debts' : 'assets') }))
})
const available = computed(() => ({ value: 'available', label: withBalance(tr('incomeLeft'), balances.value.totals.left_cents), group: tr('budget') }))
const samePlace = (source: string, target: string) => source === target || (source.startsWith('wealth:') && target === 'wealth')
const sources = computed(() => paying ? pockets.value.map(({ value, label }) => ({ value, label })) : [available.value, { value: 'existing', label: tr('moneyYouAlreadyHad'), group: tr('budget') },
  ...pockets.value, ...items.value.filter(({ value, cents, debt }) => value === old?.from || (cents > 0 && !debt))]
  .filter(({ value }) => !samePlace(value, to.value)))
const targets = computed(() => [available.value, { value: 'spent', label: tr('spent'), group: tr('budget') },
  ...pockets.value, ...items.value, ...to.value === 'wealth' ? [{ value: 'wealth', label: tr('investingAndLoans'), group: tr('wealth') }] : []]
  .filter(({ value }) => !samePlace(from.value, value)))
const categories = [{ value: '', label: tr('noCategory') },
  ...props.household.categories.filter(({ type }) => type === 'expense').map(category => ({ value: category.id, label: category.name, category }))]

const cents = computed(() => typedCents(amount.value) ?? 0)
const preview = computed(() => matching.value ? balancePreview(balances.value, { month: date.value.slice(0, 7), from: from.value, to: to.value, amount: cents.value }, line ? [] : places.value) : [])
const all = computed(() => preview.value.find(({ key, before }) => key === from.value && key !== 'available' && before > 0)?.before)
const itemName = (key: string) => items.value.find(({ value }) => value === key)?.name
const place = (key: string) => itemName(key) ?? pockets.value.find(({ value }) => value === key)?.name ?? endLabel({ kind: key as LedgerEnd['kind'] })
const title = computed(() => {
  if (line) return tr('editMove')
  if (paying) return joined(tr('payFromPocket'), place(to.value))
  return to.value === 'spent' && from.value.startsWith('pocket:') ? tr('spentFrom', { name: place(from.value) }) : tr('moveMoney')
})
const recorded = computed(() => {
  if (to.value === 'wealth') return tr('wealthStays')
  const name = uncounted && (itemName(from.value) ?? itemName(to.value))
  return name ? tr('wealthStaysNamed', { name }) : ''
})

async function save() {
  const amount_cents = inputCents(amount.value)
  if (!amount_cents) throw new Error(tr('enterANonzeroAmount'))
  await saveMovement({ date: date.value, from: moveFrom(from.value), to: moveTo(to.value, category.value), amount_cents, note: note.value.trim() }, line?.id)
  notifyDataPointsChanged()
  const moved = line ? undefined : tr('movedFromTo', { amount: budgetMoney(amount_cents), from: place(from.value), to: place(to.value) })
  return { note: moved, movedIn: date.value.slice(0, 7) }
}
const remove = line && (async () => {
  await deleteMovement(line.id)
  notifyDataPointsChanged()
  return { note: tr('moveDeleted') }
})
</script>

<template>
  <BudgetForm :title="title" :action="line || paying || to === 'spent' ? undefined : $t('move')" :save="save" :remove="remove" @close="$emit('close')">
    <p v-if="archived">{{ $t('restorePocketFirst', { name: archived.name }) }}</p>
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" :autofocus="hasKeyboard()" />
      <button v-if="all" type="button" class="use-all" @click="amount = amountInput(all)">{{ $t('useAll', { amount: budgetMoney(all) }) }}</button>
    </div>
    <ChoiceField v-model="from" :label="$t(paying ? 'pocket' : 'moveSource')" :options="sources" :placeholder="$t('chooseWhere')" required />
    <ChoiceField v-if="!paying" v-model="to" :label="$t('moveDestination')" :options="targets" :placeholder="$t('chooseWhere')" required />
    <ChoiceField v-if="to === 'spent'" v-model="category" :label="$t('spentOnOptional')" :options="categories">
      <template #option="{ option }"><CategoryOption :name="option.label" :category="option.category" /></template>
    </ChoiceField>
    <div class="form-pair">
      <label>{{ $t('date') }}<input v-model="date" type="date" required></label>
    </div>
    <NoteField v-model="note" :label="$t('noteOptional')" />
    <div v-if="from && to && cents" class="move-preview" role="status">
      <strong>{{ budgetMoney(cents) }} <span>{{ place(from) }} <ArrowRight :size="15" :aria-label="$t('movedTo')" /> {{ place(to) }}</span></strong>
      <p v-for="row in preview" :key="row.key">
        <span>{{ row.name }}</span>
        <span>{{ budgetMoney(row.before) }} <ArrowRight :size="13" :aria-label="$t('movedTo')" /> <b :class="{ short: row.after < 0 }">{{ budgetMoney(row.after) }}</b></span>
      </p>
      <p v-if="recorded">{{ recorded }}</p>
    </div>
  </BudgetForm>
</template>

<style scoped>
.move-preview p { align-items: baseline; }
.move-preview svg { margin-inline: .15rem; vertical-align: -.2em; }
</style>
