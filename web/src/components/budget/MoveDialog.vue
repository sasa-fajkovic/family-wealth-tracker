<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { deleteMovement, getBudgetMonth, getHouseholdMonth, saveMovement } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { categoryLook, itemLooks, plainLooks, pocketLook } from '../../design/itemLook'
import { joined } from '../../design/plan'
import { pocketColors } from '../../design/planColors'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth, LedgerEnd } from '../../types/budget'
import { amountInput, budgetMoney, currentMonth, isMonth, today } from '../../utils/budget'
import { inputCents, typedCents } from '../../utils/budgetAmounts'
import { balancePreview, endKey, endLabel, itemPlaces, moveFrom, moveTo, withoutMove } from '../../utils/budgetMoves'
import { hasKeyboard } from '../../utils/keyboard'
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
const withBalance = (name: string, cents: number) => matching.value ? { name, amount: budgetMoney(cents), label: `${name} · ${budgetMoney(cents)}` } : { name, label: name }
const pockets = computed(() => {
  const color = pocketColors(balances.value.pockets)
  return balances.value.pockets.map(row => ({ value: endKey({ kind: 'pocket', id: row.id }), ...withBalance(row.name, row.balance_cents), look: pocketLook(row, color(row)), group: tr('pockets') }))
})
const isItem = (end?: LedgerEnd) => end?.kind === 'wealth' && !!end.id
const uncounted = !!line && !line.booked && (isItem(line.from) || isItem(line.to))
const places = computed(() => itemPlaces(shown.value.household))
const liabilities = new Set(props.household.categories.filter(({ type }) => type === 'liability').map(({ id }) => id))
const look = itemLooks(props.household.categories)
const looks = new Map(props.household.assets.map(asset => [endKey({ kind: 'wealth', id: asset.id }), look(asset)]))
const debts = new Set(props.household.assets.filter(({ category_id }) => liabilities.has(category_id)).map(({ id }) => id))
const items = computed(() => {
  const listed = places.value.map(place => ({ ...place, ...line ? { label: place.name } : withBalance(place.name, place.cents) }))
  const past = [line?.from, line?.to].flatMap(end => end && isItem(end) && !listed.some(({ value }) => value === endKey(end))
    ? [{ value: endKey(end), name: endLabel(end), label: endLabel(end), cents: 0, debt: debts.has(end.id!) }] : [])
  return [...listed, ...past].sort((a, b) => Number(a.debt) - Number(b.debt)).map(item => ({ ...item, look: looks.get(item.value) ?? plainLooks.wealth, group: tr(item.debt ? 'debts' : 'assets') }))
})
const available = computed(() => ({ value: 'available', ...withBalance(tr('incomeLeft'), balances.value.totals.left_cents), look: plainLooks.income, group: tr('budget') }))
const samePlace = (source: string, target: string) => source === target || (source.startsWith('wealth:') && target === 'wealth')
const sources = computed(() => paying ? pockets.value.map(pocket => ({ ...pocket, group: undefined })) : [available.value, { value: 'existing', label: tr('moneyYouAlreadyHad'), look: plainLooks.owned, group: tr('budget') },
  ...pockets.value, ...items.value.filter(({ value, cents, debt }) => value === old?.from || (cents > 0 && !debt))]
  .filter(({ value }) => !samePlace(value, to.value)))
const targets = computed(() => [available.value, { value: 'spent', label: tr('spent'), look: plainLooks.costs, group: tr('budget') },
  ...pockets.value, ...items.value, ...to.value === 'wealth' ? [{ value: 'wealth', label: tr('investingAndLoans'), look: plainLooks.wealth, group: tr('wealth') }] : []]
  .filter(({ value }) => !samePlace(from.value, value)))
const categories = [{ value: '', label: tr('noCategory'), look: plainLooks.none },
  ...props.household.categories.filter(({ type }) => type === 'expense').map(category => ({ value: category.id, label: category.name, look: categoryLook(category) }))]

const cents = computed(() => typedCents(amount.value) ?? 0)
const preview = computed(() => matching.value ? balancePreview(balances.value, { month: date.value.slice(0, 7), from: from.value, to: to.value, amount: cents.value }, line ? [] : places.value) : [])
const all = computed(() => preview.value.find(({ key, before }) => key === from.value && key !== 'available' && before > 0)?.before)
const offered = (key: string) => !key.startsWith('pocket:') || pockets.value.some(({ value }) => value === key)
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
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" :autofocus="hasKeyboard()" />
      <button v-if="all" type="button" class="use-all" @click="amount = amountInput(all)">{{ $t('useAll', { amount: budgetMoney(all) }) }}</button>
    </div>
    <ChoiceField v-model="from" :label="$t(paying ? 'pocket' : 'moveSource')" :options="sources" :placeholder="$t('chooseWhere')" required />
    <ChoiceField v-if="!paying" v-model="to" :label="$t('moveDestination')" :options="targets" :placeholder="$t('chooseWhere')" required />
    <ChoiceField v-if="to === 'spent'" v-model="category" :label="$t('spentOnOptional')" :options="categories" />
    <div class="form-pair">
      <label>{{ $t('date') }}<input v-model="date" type="date" required></label>
    </div>
    <NoteField v-model="note" :label="$t('noteOptional')" />
    <div v-if="from && to && cents && offered(from) && offered(to)" class="move-preview" role="status">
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
