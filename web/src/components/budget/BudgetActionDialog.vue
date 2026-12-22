<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { getHouseholdMonth } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { openBudgetMonth } from '../../composables/useBudgetMonth'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth } from '../../types/budget'
import CopyDialog from './CopyDialog.vue'
import CostDialog from './CostDialog.vue'
import IncomeDialog from './IncomeDialog.vue'
import MoveDialog from './MoveDialog.vue'
import PocketDialog from './PocketDialog.vue'
import WealthDialog from './WealthDialog.vue'

const props = defineProps<{ action: BudgetAction }>()
const emit = defineEmits<{ close: [] }>()
const { month, form, id } = props.action
const forms = { copy: CopyDialog, cost: CostDialog, income: IncomeDialog, move: MoveDialog, pocket: PocketDialog, wealth: WealthDialog }
const ready = shallowRef<{ data: BudgetMonth; household: HouseholdMonth }>()
const error = ref('')
const slow = ref(false)

function missing(data: BudgetMonth) {
  if (!id) return false
  if (form === 'cost') return ![...data.costs, ...data.later.costs].some(row => row.id === id)
  if (form === 'pocket') return !data.pockets.some(row => row.id === id)
  return form === 'move' && !data.ledger.some(line => line.source === 'move' && line.id === id)
}

async function load() {
  error.value = ''
  try {
    const [data, household] = await Promise.all([openBudgetMonth(month), getHouseholdMonth(month)])
    if (missing(data)) throw new Error(tr('thisItemIsNoLongerInTheBudget'))
    ready.value = { data, household }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}
const timer = setTimeout(() => { slow.value = true }, 300)
onMounted(load)
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <component :is="forms[form]" v-if="ready" :action="action" :data="ready.data" :household="ready.household" @close="emit('close')" />
  <Dialog v-else-if="error || slow" visible modal :draggable="false" :header="$t('budget')" @update:visible="emit('close')">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else role="status">{{ $t('loadingBudget') }}</p>
    <Button v-if="error" :label="$t('retry')" @click="load" />
  </Dialog>
</template>
