<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, onMounted, ref, shallowRef } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { getBudgetSnapshot } from '../../api/client'
import { useBudgetSave } from '../../composables/useBudgetSheet'
import { refreshBudget } from '../../composables/useBudgetMonth'
import type { BudgetAction } from '../../composables/useActionDialog'
import type { BudgetSave, BudgetSnapshot } from '../../types/budget'
import { budgetTarget } from '../../utils/budgetPlan'
import { monthGroups } from '../../utils/budgetCategories'
import BudgetEditor from './BudgetEditor.vue'
import CategoryEditor from './CategoryEditor.vue'
import MonthActions from './MonthActions.vue'
import PocketEditor from './PocketEditor.vue'

const props = defineProps<{ action: BudgetAction }>()
const emit = defineEmits<{ close: [] }>()
const { month, add, asset, expense, item, copy } = props.action
const snapshot = shallowRef<BudgetSnapshot>()
const error = ref('')
const section = add === 'income-category' ? 'income' : 'costs'
const names = computed(() => snapshot.value ? monthGroups(snapshot.value.state.budget, snapshot.value.month, section).map(([name]) => name) : [])
const { saving, problem, conflict, submit } = useBudgetSave(() => emit('close'))
const save = (next: BudgetSave) => submit(() => next)
const target = computed(() => snapshot.value && budgetTarget(snapshot.value.month, add, item, asset, expense))

async function load() {
  error.value = ''
  try {
    const data = await getBudgetSnapshot(month)
    if (data.month.month !== month) throw new Error(tr('theServerReturnedADifferentMonth'))
    if (item && !data.month.occurrences.some(row => row.id === item)) throw new Error(tr('thisItemIsNoLongerInTheBudget'))
    snapshot.value = data
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}
function reload() {
  emit('close')
  refreshBudget()
}
onMounted(load)
</script>

<template>
  <Dialog v-if="!snapshot" visible modal :header="$t('budget')" @update:visible="emit('close')">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else role="status">{{ $t('loadingBudget') }}</p>
    <Button v-if="error" :label="$t('retry')" @click="load" />
  </Dialog>
  <MonthActions v-else-if="copy" copy-only :copy-from="copy" :data="snapshot.month" :state="snapshot.state"
    :disabled="false" @close="emit('close')" @reload="reload" />
  <BudgetEditor v-else-if="target" :target="target" :state="snapshot.state" @close="emit('close')" @reload="reload" />
  <PocketEditor v-else-if="add === 'pocket'" :state="snapshot.state" :month="month"
    :saving="saving" :error="problem" :conflict="conflict" @close="emit('close')" @save="save" @reload="reload" />
  <CategoryEditor v-else :action="{ kind: 'add', section }" :month="month" :state="snapshot.state" :visible-names="names"
    :saving="saving" :conflict="conflict" :problem="problem" @close="emit('close')" @save="save" @reload="reload" />
</template>
