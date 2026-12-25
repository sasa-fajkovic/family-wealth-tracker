<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BudgetAction } from '../../composables/useActionDialog'
import { editMonth } from '../../composables/useBudgetMonth'
import { useRemoval } from '../../composables/useRemoval'
import { tr } from '../../i18n'
import type { HouseholdMonth, IconId } from '../../types'
import type { BudgetMonth } from '../../types/budget'
import { amountInput, budgetMoney, monthName } from '../../utils/budget'
import { inputCents, lineKey, removalEdit, typedCents } from '../../utils/budgetAmounts'
import { assetsIn } from '../../utils/household'
import { hasKeyboard } from '../../utils/keyboard'
import { changedMonths, removeLabel, repeatEdit, type Schedule } from '../../utils/repeats'
import CategoryOption from '../ui/CategoryOption.vue'
import ChoiceField from '../ui/ChoiceField.vue'
import IconField from '../ui/IconField.vue'
import NoteField from '../ui/NoteField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'
import RepeatFields from './RepeatFields.vue'
import UnfilledNote from './UnfilledNote.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { month, pockets } = props.data
const removal = useRemoval()
const listed = props.data.costs.find(cost => cost.id === props.action.id)
const planned = listed ? undefined : props.data.later.costs.find(cost => cost.id === props.action.id)
const row = listed ?? planned
const known = new Set([...props.data.costs, ...props.data.later.costs].map(({ id }) => id))
const categories = props.household.categories.filter(category => category.type === 'expense')
const assets = assetsIn(props.household.categories, props.household.assets)

const name = ref(row?.name ?? '')
const category = ref(row?.category ?? categories.find(({ id, name }) => id === props.action.category || name === props.action.category)?.name ?? '')
const amount = ref(props.action.amount ?? (row ? amountInput(row.amount_cents) : ''))
const day = ref(String(row?.day ?? props.action.day ?? ''))
const note = ref(listed?.note ?? '')
const icon = ref<IconId | undefined>(row?.icon)
const owner = ref(row?.property_id ?? '')
const before: Schedule | undefined = row && { every: listed?.ended ? 0 : row.every ?? 1, next: planned?.next ?? month }
const schedule = ref<Schedule>(before ?? { every: 1, next: month })
const income = tr('thisMonthsIncome')
const paidFrom = ref(row?.pocket ?? income)
const saving = ref(true)
const group = computed(() => categories.find(({ name }) => name.toLowerCase() === category.value.trim().toLowerCase()))
const owners = [{ value: '', label: tr('noAsset') }, ...assets.map(({ id, name }) => ({ value: id, label: name }))]

const pocketName = computed(() => paidFrom.value.trim() === income ? '' : paidFrom.value.trim())
const pocket = computed(() => pockets.find(({ name }) => name.toLowerCase() === pocketName.value.toLowerCase()))
const share = computed(() => {
  const { every } = schedule.value
  const known = !pocketName.value || (row?.pocket_id && row.pocket_id === pocket.value?.id)
  const once = row?.continued && !repeatEdit(schedule.value, before)
  return known || once || every < 2 || !props.data.filled ? 0 : Math.ceil((typedCents(amount.value) ?? 0) / every)
})

const noted = computed(() => {
  const { every, next } = schedule.value
  if (every > 1 && next !== month) return false
  return !planned || every < 2 || (!props.data.expected && !!repeatEdit(schedule.value, before))
})
const setAside = computed(() => pocket.value?.amount_cents ?? 0)
const laterFilled = props.data.filled_months.some(key => key > month)

async function save() {
  const from = pocket.value ? { pocket_id: pocket.value.id } : pocketName.value ? { pocket: pocketName.value } : undefined
  const { costs, later } = await editMonth(month, { costs: [{
    id: row?.id, name: name.value.trim(), amount_cents: inputCents(amount.value), day: Number(day.value) || null,
    icon: icon.value ?? null, property_id: owner.value || null, repeat: repeatEdit(schedule.value, before), ...(from ?? { pocket_id: null }),
    ...(group.value ? { category_id: group.value.id } : { category: category.value.trim() }),
    ...(share.value && saving.value && { share_cents: share.value }), ...(noted.value && { note: note.value.trim() }),
  }] })
  const id = row?.id ?? [...costs, ...later.costs].find(cost => !known.has(cost.id))?.id
  return { key: id ? lineKey('cost', id) : undefined }
}
async function remove() {
  const { id, name, amount_cents, pocket } = row!
  const { every, next } = before!
  const removed = await removal({ name, month: next, listed: !!listed, every, earlier: listed?.earlier, pocket })
  if (!removed) return false
  const { note, ...scope } = removed
  await editMonth(month, removalEdit(lineKey('cost', id), amount_cents, scope))
  return { note }
}
function selectDefault({ target }: Event) {
  if (!pocketName.value && target instanceof HTMLInputElement) target.select()
}
</script>

<template>
  <BudgetForm :title="row ? $t('editName', { name: row.name }) : $t('addCost')" :save="save" :remove="row && remove" :remove-label="removeLabel(before)" @close="$emit('close')">
    <div class="name-pair">
      <IconField v-model="icon" kind="item" section="costs" :name="name" :category="category" :color="group?.color ?? row?.color" :fallback="group?.icon" />
      <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" :autofocus="hasKeyboard()" :placeholder="$t('costExample')"></label>
    </div>
    <SuggestionField v-model="category" :label="$t('category')" :options="categories.map(item => item.name)" pattern=".*\S.*" required :placeholder="$t('chooseOrEnterACategory')">
      <template #option="{ option }"><CategoryOption :name="option" :category="categories.find(({ name }) => name === option)" /></template>
    </SuggestionField>
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" />
      <DayField v-model="day" />
    </div>
    <RepeatFields v-model="schedule" :month="month" :listed="!!listed" :before="before" />
    <p class="form-hint">{{ changedMonths(data, schedule, before, listed) }}</p>
    <SuggestionField v-model="paidFrom" :label="$t('paidFrom')" :options="[income, ...pockets.filter(({ archived }) => !archived).map(item => item.name)]" :placeholder="$t('chooseOrEnterAPocket')" @focusin="selectDefault" @click="selectDefault" />
    <label v-if="share" class="form-check">
      <input v-model="saving" type="checkbox">
      <span>{{ $t('putMoreInto', { amount: budgetMoney(share), name: pocket?.name ?? pocketName, month: monthName(month), before: budgetMoney(setAside), after: budgetMoney(setAside + share) }) }}<small>{{ $t('copiesKeepIt') }}{{ laterFilled ? ' ' + $t('filledStayAsTheyAre') : '' }}</small></span>
    </label>
    <ChoiceField v-if="assets.length" v-model="owner" :label="$t('belongsToOptional')" :options="owners" />
    <NoteField v-if="noted" v-model="note" :label="$t('noteForMonth', { month: monthName(month) })" />
    <UnfilledNote v-if="!row" :data="data" />
  </BudgetForm>
</template>
