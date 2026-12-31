<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { getHouseholdMonth } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { openBudgetMonth } from '../../composables/useBudgetMonth'
import { tr } from '../../i18n'
import { isActiveItem } from '../../utils/household'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth } from '../../types/budget'
import { lineRow, type LineKey } from '../../utils/budgetAmounts'
import CopyDialog from './CopyDialog.vue'
import CostDialog from './CostDialog.vue'
import IncomeDialog from './IncomeDialog.vue'
import MoveDialog from './MoveDialog.vue'
import NoteDialog from './NoteDialog.vue'
import PocketDialog from './PocketDialog.vue'
import PriceDialog from './PriceDialog.vue'
import WealthDialog from './WealthDialog.vue'

const props = defineProps<{ action: BudgetAction }>()
const emit = defineEmits<{ close: [] }>()
const { month, form, id } = props.action
const forms = { copy: CopyDialog, cost: CostDialog, income: IncomeDialog, move: MoveDialog, note: NoteDialog, pocket: PocketDialog, wealth: WealthDialog }
const ready = shallowRef<{ data: BudgetMonth; household: HouseholdMonth }>()
const error = ref('')
const slow = ref(false)

function monthly({ expected }: BudgetMonth) {
  return form === 'cost' && !!expected?.costs.some(row => row.id === id && !row.every)
}
function planned({ later }: BudgetMonth) {
  const rows = form === 'cost' ? later.costs : form === 'income' ? later.income : []
  return rows.find(row => row.id === id)
}
function missing(data: BudgetMonth, { assets }: HouseholdMonth) {
  if (!id || monthly(data)) return false
  if (form === 'income' || form === 'wealth') return !planned(data) && ![...data.income, ...data.wealth].some(row => row.asset_id === id) && !assets.some(asset => asset.id === id && isActiveItem(asset, month))
  if (form === 'cost') return !planned(data) && ![...data.costs, ...data.open_costs ?? []].some(row => row.id === id)
  if (form === 'note') return !lineRow(data, id as LineKey)
  if (form === 'pocket') return !data.pockets.some(row => row.id === id)
  return form === 'move' && !data.ledger.some(line => line.source === 'move' && line.id === id)
}

async function load() {
  error.value = ''
  try {
    const [shown, household] = await Promise.all([openBudgetMonth(month), getHouseholdMonth(month).load()])
    if (missing(shown, household)) throw new Error(tr('thisItemIsNoLongerInTheBudget'))
    const target = (!monthly(shown) && planned(shown)?.change_in) || month
    ready.value = { data: target === month ? shown : await openBudgetMonth(target), household }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}
const dialog = computed(() => ready.value && monthly(ready.value.data) ? PriceDialog : forms[form])
const timer = setTimeout(() => { slow.value = true }, 300)
onMounted(load)
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <component :is="dialog" v-if="ready" :action="action" :data="ready.data" :household="ready.household" @close="emit('close')" />
  <Dialog v-else-if="error || slow" visible modal :draggable="false" :header="$t('budget')" @update:visible="emit('close')">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else role="status">{{ $t('loadingBudget') }}</p>
    <Button v-if="error" :label="$t('retry')" @click="load" />
  </Dialog>
</template>
