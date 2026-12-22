<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { properties } from '../../../../server/src/shared/itemRoles'
import ChoiceField from '../ui/ChoiceField.vue'
import { getHouseholdMonth } from '../../api/client'
import type { BudgetRule } from '../../types/budget'
import type { Asset, HouseholdMonth } from '../../types'
import { budgetMoney, isMonth, linkedCutoff } from '../../utils/budget'

const props = defineProps<{
  allowLink: boolean; income: boolean; month: string; selected?: string; suggested?: string; rules: BudgetRule[]; rule?: BudgetRule
}>()
const emit = defineEmits<{ loaded: [snapshot: HouseholdMonth]; select: [item?: Asset, category?: string, suggestion?: number] }>()
const data = shallowRef<HouseholdMonth>()
const failed = ref(false)
const retry = ref(0)
watch([() => props.month, retry], async ([month], _, invalidate) => {
  let stale = false
  invalidate(() => { stale = true })
  failed.value = false
  if (!isMonth(month)) return
  try {
    const result = await getHouseholdMonth(month)
    if (!stale) data.value = result
  } catch {
    if (!stale) failed.value = true
  }
}, { immediate: true })

const property = defineModel<string>('property', { required: true })
const propertyOptions = computed(() => {
  const snapshot = data.value
  const homes = snapshot ? properties(snapshot.categories, snapshot.assets) : []
  return [{ value: '', label: tr('noProperty') }, ...homes.map(item => ({ value: item.id, label: item.name }))]
})

const choices = computed(() => {
  const snapshot = data.value
  if (!snapshot || !props.allowLink) return []
  const kind = props.income ? 'cash-inflow' : 'liability'
  const categories = new Map(snapshot.categories.filter(c => c.type === kind).map(c => [c.id, c.name]))
  const people = new Map(snapshot.persons.map(p => [p.id, p.name]))
  const balances = new Map(snapshot.balances.map(b => [b.asset_id, b]))
  const linked = new Set(props.rules.filter(r => r.asset_id && r.id !== props.rule?.id && linkedCutoff(r, props.month)).map(r => r.asset_id))
  return snapshot.assets.flatMap(item => {
    const category = categories.get(item.category_id)
    if (!category) return []
    const blocked = item.archived || (item.closed_at && item.closed_at < props.month) || linked.has(item.id)
    if (blocked && item.id !== props.selected) return []
    const point = balances.get(item.id)
    const value = point?.value ?? point?.previous?.value
    const cents = value == null ? undefined : Math.round(value * 100)
    return [{ item, category, owner: people.get(item.person_id), cents: Number.isSafeInteger(cents) ? cents : undefined }]
  })
})
const current = computed(() => choices.value.find(entry => entry.item.id === props.selected))

const options = computed(() => [
  { value: '', label: props.income ? tr('manualIncome') : tr('regularExpense') },
  ...(props.selected && !current.value ? [{ value: props.selected, label: props.selected }] : []),
  ...choices.value.map(({ item, owner }) => ({ value: item.id, label: item.name + ' · ' + owner })),
])

const suggestion = ref(props.suggested)
watch(data, snapshot => {
  if (snapshot) emit('loaded', snapshot)
  const id = suggestion.value
  if (!snapshot || !id || !choices.value.some(choice => choice.item.id === id)) return
  choose(id)
  suggestion.value = undefined
})

function choose(id: string) {
  const result = choices.value.find(entry => entry.item.id === id)
  const cents = result?.cents
  emit('select', result?.item, result?.category, props.income && cents !== undefined && cents >= 0 ? cents : undefined)
}
</script>

<template>
  <div v-if="failed || choices.length || selected || suggestion" class="link-field">
    <p v-if="failed" role="alert">{{ $t('couldnTLoadHousehold') }} <button type="button" @click="retry++">{{ $t('tryAgain') }}</button></p>
    <p v-else-if="suggestion && data?.month !== month" role="status">{{ $t('loadingHouseholdLabel') }}</p>
    <p v-else-if="suggestion" role="alert">{{ $t('thisItemIsUnavailableOrAlreadyLinkedReopen') }}</p>
    <template v-else>
      <ChoiceField :label="income ? $t('householdIncomeSource') : $t('householdDebt')" :model-value="selected ?? ''"
        :disabled="data?.month !== month" :options="options" @update:model-value="choose" />
      <p v-if="current && income">{{ $t('monthlyReceiptsInBalancesReplaceTheExpectedAmount') }}</p>
      <p v-else-if="current">{{ current.cents === undefined ? '' : budgetMoney(Math.abs(current.cents)) + ' owed. ' }}{{ $t('enterOnlyTheMonthlyPaymentBelow') }}</p>
      <p v-if="rule && (selected || rule.asset_id)">{{ $t('thisLinkAppliesToTheWholeRecurringRule') }}</p>
    </template>
  </div>
  <ChoiceField v-if="!income && !selected && propertyOptions.length > 1" v-model="property"
    :label="$t('linkedPropertyOptional')" :options="propertyOptions" :disabled="data?.month !== month" />
</template>

<style scoped>
.link-field { display: grid; gap: .38rem; min-width: 0; border-radius: var(--wt-radius); background: var(--wt-selected); padding: .7rem .8rem; }
p { font-size: .8rem; line-height: 1.45; color: var(--wt-text-muted); margin: 0; }
button { color: var(--wt-accent); font-weight: 600; }
</style>
