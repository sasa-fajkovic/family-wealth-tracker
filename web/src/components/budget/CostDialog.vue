<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { getBudgetState } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { editMonth, expectedIn } from '../../composables/useBudgetMonth'
import { usePlanRemoval, useRemoval } from '../../composables/useRemoval'
import { itemLooks, plainLooks, pocketLook } from '../../design/itemLook'
import { pocketColors } from '../../design/planColors'
import { tr } from '../../i18n'
import type { HouseholdMonth, IconId } from '../../types'
import type { BudgetMonth, CostLine, Payment } from '../../types/budget'
import { amountInput, budgetMoney, monthName, paymentLabels } from '../../utils/budget'
import { inputCents, lineKey, removalEdit, typedCents } from '../../utils/budgetAmounts'
import { costKey, earlierCosts } from '../../utils/earlierCosts'
import { assetsIn } from '../../utils/household'
import { changedMonths, isRunning, removeLabel, repeatEdit, type Schedule } from '../../utils/repeats'
import CategoryField from '../ui/CategoryField.vue'
import ChoiceField from '../ui/ChoiceField.vue'
import HelpField from '../ui/HelpField.vue'
import IconField from '../ui/IconField.vue'
import NoteField from '../ui/NoteField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import CostName from './CostName.vue'
import DayField from './DayField.vue'
import PaymentMark from './PaymentMark.vue'
import RepeatFields from './RepeatFields.vue'
import UnfilledNote from './UnfilledNote.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
const emit = defineEmits<{ close: [] }>()
const { month, pockets } = props.data
const removal = useRemoval()
const removeInPlan = usePlanRemoval(() => emit('close'))
const listed = props.data.costs.find(cost => cost.id === props.action.id)
const planned = listed ? undefined : props.data.later.costs.find(cost => cost.id === props.action.id)
const open = listed || planned ? undefined : props.data.open_costs?.find(cost => cost.id === props.action.id)
const row = listed ?? planned ?? open
const known = new Set([...props.data.costs, ...props.data.later.costs].map(({ id }) => id))
const categories = props.household.categories.filter(category => category.type === 'expense')
const assets = assetsIn(props.household.categories, props.household.assets)

const name = ref(row?.name ?? '')
const category = ref(row?.category_id ?? categories.find(({ id, name }) => id === props.action.category || name === props.action.category)?.id ?? '')
const amount = ref(props.action.amount ?? (row ? amountInput(row.amount_cents) : ''))
const day = ref(String(row?.day ?? props.action.day ?? ''))
const note = ref(listed?.note ?? '')
const icon = ref<IconId | undefined>(row?.icon)
const person = ref(row?.person_id ?? '')
const owner = ref(row?.property_id ?? '')
const payment = ref<Payment | ''>(row?.payment ?? '')
const before: Schedule | undefined = row && !open ? { every: listed?.ended ? 0 : row.every ?? 1, next: planned?.next ?? month } : undefined
const running = !!listed && isRunning(listed)
const schedule = ref<Schedule>(before ?? { every: open && open.every === undefined ? 1 : 0, next: month })
const paidFrom = ref(row?.pocket_id ?? '')
const saving = ref(true)
const group = computed(() => categories.find(({ id }) => id === category.value))
const people = [{ value: '', label: tr('shared') }, ...props.household.persons.map(({ id, name }) => ({ value: id, label: name }))]
const look = itemLooks(props.household.categories)
const owners = [{ value: '', label: tr('noAsset'), look: plainLooks.none }, ...assets.map(asset => ({ value: asset.id, label: asset.name, look: look(asset) }))]

const ways = [{ value: '' as const, label: tr('notSet') }, ...(['direct-debit', 'manual'] as const).map(value => ({ value, label: tr(paymentLabels[value]) }))]
const own = row?.pocket_id && !pockets.some(({ id }) => id === row.pocket_id) ? [{ id: row.pocket_id, name: row.pocket! }] : []
const color = pocketColors(pockets)
const offered = [...pockets, ...own].map(item => ({ value: item.id, label: item.name, look: pocketLook(item, color(item)), group: tr('pockets') }))
const payers = [{ value: '', label: tr('thisMonthsBudget'), look: plainLooks.income, group: offered.length ? tr('budget') : undefined }, ...offered]
const pocket = computed(() => pockets.find(({ id }) => id === paidFrom.value))
const share = computed(() => {
  const { every } = schedule.value
  const known = !pocket.value || row?.pocket_id === pocket.value.id
  const once = row?.continued && !repeatEdit(schedule.value, before)
  return pocket.value?.pays_bills || known || once || every < 2 || !props.data.filled ? 0 : Math.ceil((typedCents(amount.value) ?? 0) / every)
})

const noted = computed(() => {
  const { every, next } = schedule.value
  if (every > 1 && next !== month) return false
  return !planned || every < 2 || (!props.data.expected && !!repeatEdit(schedule.value, before))
})
const setAside = computed(() => pocket.value?.amount_cents ?? 0)
const laterFilled = props.data.filled_months.some(key => key > month)

const earlier = shallowRef<CostLine[]>([])
if (!row) {
  const { costs, later, skipped = [] } = props.data
  const here = [...costs, ...later.costs, ...skipped, ...expectedIn(props.data)?.costs ?? []]
  getBudgetState().show(({ budget }) => { earlier.value = earlierCosts(budget, here) }).catch(() => {})
}
function reuse(cost: CostLine) {
  name.value = cost.name
  category.value = cost.category_id
  icon.value = cost.icon
  person.value = cost.person_id ?? ''
}

async function save() {
  const key = costKey({ name: name.value, category_id: category.value, person_id: person.value })
  const { costs, later } = await editMonth(month, { costs: [{
    id: row?.id ?? earlier.value.find(cost => costKey(cost) === key)?.id, name: name.value.trim(), category_id: category.value, amount_cents: inputCents(amount.value), day: Number(day.value) || null,
    icon: icon.value ?? null, person_id: person.value || null, property_id: owner.value || null, payment: payment.value || null, repeat: repeatEdit(schedule.value, before), pocket_id: paidFrom.value || null,
    ...(share.value && saving.value && { share_cents: share.value }), ...(noted.value && { note: note.value.trim() }),
  }] })
  const id = row?.id ?? [...costs, ...later.costs].find(cost => !known.has(cost.id))?.id
  return { key: id ? lineKey('cost', id) : undefined }
}
async function remove() {
  const { id, name, amount_cents, pocket } = row!
  const { every, next } = before ?? { every: 0, next: month }
  const removed = await removal({ name, month: next, listed: !!listed, every, running, continued: listed?.continued, earlier: listed?.earlier, pocket })
  if (!removed) return false
  const key = lineKey('cost', id)
  if (listed) return removeInPlan(key, month, removed)
  await editMonth(removed.scope.skip ? next : month, removalEdit(key, amount_cents, removed.scope))
  return { note: removed.note }
}
</script>

<template>
  <BudgetForm :title="row ? $t('editName', { name: row.name }) : $t('addCost')" :save="save" :remove="row && remove" :remove-label="removeLabel(before, running)" @close="$emit('close')">
    <div class="name-pair">
      <IconField v-model="icon" kind="item" section="costs" :name="name" :category="group?.name" :color="group?.color ?? row?.color" :fallback="group?.icon" />
      <CostName v-model="name" :earlier="earlier" :household="household" @pick="reuse" />
    </div>
    <HelpField :text="$t('helpCategory')" :about="$t('category')">
      <CategoryField v-model="category" :categories="categories" />
    </HelpField>
    <div class="form-pair">
      <HelpField :text="$t('helpCostAmount')" :about="$t('amount')">
        <AmountField v-model="amount" :label="$t('amount')" />
      </HelpField>
      <HelpField :text="$t('helpCostDay')" :about="$t('dayOptional')">
        <DayField v-model="day" />
      </HelpField>
    </div>
    <RepeatFields v-model="schedule" :month="month" :listed="!!listed" :ends="running && !(listed?.every && listed.ended && listed.continued)" :before="before" />
    <p class="form-hint">{{ changedMonths(data, schedule, before, listed, { running }) }}</p>
    <HelpField :text="$t('helpPaidFrom')" :about="$t('paidFrom')">
      <ChoiceField v-model="paidFrom" :label="$t('paidFrom')" :options="payers" />
    </HelpField>
    <label v-if="share" class="form-check">
      <input v-model="saving" type="checkbox">
      <span>{{ $t('putMoreInto', { amount: budgetMoney(share), name: pocket!.name, month: monthName(month), before: budgetMoney(setAside), after: budgetMoney(setAside + share) }) }}<small>{{ $t('copiesKeepIt') }}{{ laterFilled ? ' ' + $t('filledStayAsTheyAre') : '' }}</small></span>
    </label>
    <HelpField :text="$t('helpPayment')" :about="$t('payment')">
      <ChoiceField v-model="payment" :label="$t('payment')" :options="ways">
        <template #option="{ option }"><PaymentMark v-if="option.value" :payment="option.value" worded /><template v-else>{{ option.label }}</template></template>
      </ChoiceField>
    </HelpField>
    <HelpField v-if="household.persons.length > 1" :text="$t('helpPerson')" :about="$t('person')">
      <ChoiceField v-model="person" :label="$t('person')" :options="people" />
    </HelpField>
    <HelpField v-if="assets.length" :text="$t('helpLinked')" :about="$t('linkedToOptional')">
      <ChoiceField v-model="owner" :label="$t('linkedToOptional')" :options="owners" />
    </HelpField>
    <HelpField v-if="noted" :text="$t('helpNote')" :about="$t('note')">
      <NoteField v-model="note" :label="$t('noteForMonth', { month: monthName(month) })" />
    </HelpField>
    <UnfilledNote v-if="!row || open" :data="data" />
  </BudgetForm>
</template>
