<script setup lang="ts">
import { computed, ref } from 'vue'
import { createPocket, deletePocket, updatePocket } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { editMonth, openBudgetMonth } from '../../composables/useBudgetMonth'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { distinctColors } from '../../design/planColors'
import { tr } from '../../i18n'
import type { HouseholdMonth, IconId } from '../../types'
import type { BudgetMonth, Pocket, PocketPatch, PocketRow } from '../../types/budget'
import { amountInput, currentMonth, monthName, today } from '../../utils/budget'
import { inputCents, lineKey } from '../../utils/budgetAmounts'
import { hasKeyboard } from '../../utils/keyboard'
import ChoiceField from '../ui/ChoiceField.vue'
import HelpField from '../ui/HelpField.vue'
import IconField from '../ui/IconField.vue'
import NoteField from '../ui/NoteField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'
import UnfilledNote from './UnfilledNote.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const confirm = useDangerConfirm()
const pocket = props.data.pockets.find(({ id }) => id === props.action.id)

const setsAside = pocket && props.data.filled

const name = ref(pocket?.name ?? '')
const description = ref(pocket?.description ?? '')
const icon = ref<IconId | undefined>(pocket?.icon)
const iconColor = ref(pocket?.icon_color)
const person = ref(pocket?.person_id ?? '')
const people = [{ value: '', label: tr('shared') }, ...props.household.persons.map(({ id, name }) => ({ value: id, label: name }))]
const openFrom = ref(pocket?.open_from ?? [month, currentMonth()].sort()[0])
const closed = ref(!!pocket?.closed_at)
const closedAt = ref(pocket?.closed_at ?? [openFrom.value, currentMonth()].sort()[1])
const paysBills = ref(!!pocket?.pays_bills)
const auto = computed(() => paysBills.value && month >= currentMonth())
const others = props.data.pockets.filter(row => row !== pocket).map(row => row.name)
const automaticColor = computed(() => distinctColors([...others, name.value], 'pockets')(name.value))
const amount = ref(props.action.amount ?? (setsAside ? amountInput(pocket.amount_cents) : ''))
const day = ref(String(pocket?.day ?? ''))
const note = ref(pocket?.note ?? '')

function changed<T extends object>(next: T, before: { [K in keyof T]?: T[K] | null }): Partial<T> {
  const keys = Object.keys(next) as (keyof T)[]
  return Object.fromEntries(keys.filter(key => next[key] !== (before[key] ?? null)).map(key => [key, next[key]])) as Partial<T>
}
async function saveLine(row: PocketRow) {
  const changes = changed({ day: Number(day.value) || null, note: note.value.trim() || null }, row)
  const amount_cents = auto.value ? row.amount_cents : inputCents(amount.value)
  if (amount_cents === row.amount_cents && !Object.keys(changes).length) return
  const edit = { pocket_id: row.id, ...(!auto.value && (!row.amount_cents || amount_cents !== row.amount_cents) && { amount_cents }), ...changes }
  await editMonth(month, { pockets: [edit] })
}
const saved = ({ id }: Pick<Pocket, 'id'>) => ({ key: lineKey('pocket', id) })
async function update(id: string, changes: PocketPatch) {
  await updatePocket(id, changes)
  await openBudgetMonth(month)
}
async function save() {
  const fields = { name: name.value.trim(), description: description.value.trim() || null, icon: icon.value ?? null, icon_color: iconColor.value ?? null, person_id: person.value || null, open_from: openFrom.value }
  if (pocket) {
    const { closed_at, ...changes } = changed({ ...fields, pays_bills: paysBills.value || null, closed_at: closed.value ? closedAt.value : null }, pocket)
    if (closed_at && changes.pays_bills === null) await update(pocket.id, { pays_bills: null })
    if (closed_at && setsAside) await saveLine(pocket)
    if (closed_at !== undefined || Object.keys(changes).length) await update(pocket.id, { ...changes, closed_at })
    if (!closed_at && setsAside) await saveLine(pocket)
    return saved(pocket)
  }
  const amount_cents = amount.value.trim() ? inputCents(amount.value) : 0
  return saved(await createPocket({
    name: fields.name, description: fields.description ?? undefined, icon: icon.value, icon_color: iconColor.value, person_id: person.value || undefined, pays_bills: paysBills.value || undefined, open_from: openFrom.value,
    ...(amount_cents && { starting: { date: openFrom.value === currentMonth() ? today() : openFrom.value + '-01', amount_cents } }),
  }))
}

const remove = pocket && (async () => {
  const { id, name } = pocket
  if (!await confirm({ title: tr('removeName', { name }), message: tr('removePocketDetails'), action: tr('remove') })) return false
  await deletePocket(id)
  return { note: tr('nameRemoved', { name }) }
})
</script>

<template>
  <BudgetForm :title="pocket ? $t('editName', { name: pocket.name }) : $t('newPocket')" :save="save" :remove="remove" @close="$emit('close')">
    <div class="name-pair">
      <IconField v-model="icon" v-model:item-color="iconColor" colored kind="item" section="pocket" :name="name" :color="automaticColor" />
      <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" :autofocus="hasKeyboard()" :placeholder="$t('eGHolidays')"></label>
    </div>
    <HelpField :text="$t('helpDescription')" :about="$t('description')">
      <NoteField v-model="description" :label="$t('descriptionOptional')" />
    </HelpField>
    <HelpField v-if="household.persons.length > 1" :text="$t('helpPerson')" :about="$t('person')">
      <ChoiceField v-model="person" :label="$t('person')" :options="people" />
    </HelpField>
    <HelpField :text="$t('helpRecurring')" :about="$t('paysBills')">
      <label class="form-check"><input v-model="paysBills" type="checkbox">{{ $t('paysBills') }}</label>
    </HelpField>
    <div class="form-pair pocket-period">
      <HelpField :text="$t('helpOpenFrom')" :about="$t('openFrom')">
        <label>{{ $t('openFrom') }}<input v-model="openFrom" class="wt-field" type="month" required></label>
      </HelpField>
      <label v-if="closed">{{ $t('closedAt') }}<input v-model="closedAt" class="wt-field" type="month" required :min="openFrom"></label>
    </div>
    <HelpField v-if="pocket" :text="$t('helpClosed')" :about="$t('pocketClosed')">
      <label class="form-check"><input v-model="closed" type="checkbox">{{ $t('pocketClosed') }}</label>
    </HelpField>
    <fieldset v-if="setsAside" class="pocket-month">
      <legend>{{ $t('setAsideIn', { month: monthName(month) }) }}</legend>
      <div class="form-pair">
        <HelpField v-if="!auto" :text="$t('helpPocketAmount')" :about="$t('amount')">
          <AmountField v-model="amount" :label="$t('amount')" />
        </HelpField>
        <HelpField :text="$t('helpPocketDay')" :about="$t('dayOptional')">
          <DayField v-model="day" />
        </HelpField>
      </div>
      <HelpField :text="$t('helpNote')" :about="$t('note')">
        <NoteField v-model="note" :label="$t('noteOptional')" />
      </HelpField>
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
@media (max-width: 374px) { .pocket-period { grid-template-columns: minmax(0,1fr); } }
</style>
