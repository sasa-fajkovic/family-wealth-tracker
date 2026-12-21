<script setup lang="ts">
import { budgetTarget } from '../utils/budgetPlan'
import { useActionDialog } from '../composables/useActionDialog'
import { ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import BudgetEditor from '../components/budget/BudgetEditor.vue'
import BudgetSheet from '../components/budget/BudgetSheet.vue'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import MonthActions from '../components/budget/MonthActions.vue'
import type { BudgetBucket } from '../types/budget'
import { useBudgetMonth } from '../composables/useBudgetMonth'

const route = useRoute()
const router = useRouter()
const view = ref({ focus: 'all', group: '', query: '' })
watch([() => route.query.focus, () => route.query.group], ([focus, group]) => {
  view.value = {
    focus: typeof focus === 'string' && ['income','costs','pockets'].includes(focus) ? focus : 'all',
    group: typeof group === 'string' ? group : '',
    query: '',
  }
}, { immediate: true })
const quick = ref(route.query.mode === 'quick')
const actions = ref<InstanceType<typeof MonthActions>>()
const sheet = ref<InstanceType<typeof BudgetSheet>>()
const { month, requestedMonth, switching, selectMonth, data, state, copyFrom, target, openEditor, error, reload } = useBudgetMonth()
const { blocked } = useActionDialog()
watchEffect(onCleanup => {
  blocked.value = !!(sheet.value?.dirty || sheet.value?.saving || switching.value)
  onCleanup(() => { blocked.value = false })
})
const expansion = ref<Record<string, boolean>>({})
let pendingCategory = ''
watch(month, () => {
  expansion.value = pendingCategory ? { [pendingCategory]: true } : {}
  pendingCategory = ''
}, { flush: 'sync' })
const categoryToFocus = ref('')
watch(data, rows => {
  if (!rows || !categoryToFocus.value) return
  const key = CSS.escape('add-' + categoryToFocus.value)
  document.querySelector<HTMLElement>(`[data-budget-opener="${key}"]`)?.focus()
  categoryToFocus.value = ''
}, { flush: 'post' })
watch(sheet, active => {
  const { focus, group } = view.value
  const { pocket, add, item, copy } = route.query
  if (!active || pocket || add || item || copy || quick.value) return
  if (focus === 'income' || focus === 'costs' || focus === 'pockets') void active.jumpTo(focus, group)
}, { once: true, flush: 'post' })
watch([sheet, () => route.query.pocket, switching], ([active, id]) => {
  if (switching.value || !active || typeof id !== 'string' || route.query.add || route.query.item || route.query.copy) return
  if (data.value?.pockets.some(p => p.id === id)) void active.jumpTo('pockets', id)
  void router.replace({ query: { ...route.query, pocket: undefined } })
}, { flush: 'post' })
watch([actions, () => route.query.copy, switching], ([controls, from]) => {
  if (switching.value || !controls || typeof from !== 'string' || target.value || route.query.add || route.query.item) return
  controls.openCopy(from)
  void router.replace({ query: { ...route.query, copy: undefined } })
}, { flush: 'post' })
watch([sheet, () => route.query.add, () => route.query.item, switching], ([active, request, item]) => {
  if (switching.value || !active || !data.value || (!request && !item) || active.saving) return
  if (active.dirty) active.discard()
  const editor = budgetTarget(data.value, request, item, route.query.asset, route.query.expense)
  if (editor) target.value = editor
  else if (typeof request === 'string') active.quickAdd(request)
  void router.replace({ query: { ...route.query, add: undefined, item: undefined, asset: undefined } })
}, { flush: 'post' })

function refreshPlan() {
  view.value = { focus: 'all', group: '', query: '' }
  expansion.value = {}
  reload()
}
function showAdded(start: string, category: string, bucket: BudgetBucket) {
  quick.value = false
  const section = bucket === 'income' ? 'income' : 'costs'
  view.value = { focus: view.value.focus === 'all' ? 'all' : section, group: '', query: '' }
  const key = section + ':' + category
  if (start !== month.value && target.value?.kind === 'new-rule' && target.value.defaults) {
    pendingCategory = key
    selectMonth(start)
  } else expansion.value[key] = true
}
function showCategory(key: string) {
  if (key) quick.value = false
  categoryToFocus.value = key
  if (key) {
    expansion.value[key] = true
    view.value = { focus: key.split(':')[0], group: '', query: '' }
  }
}
</script>

<template>
  <BudgetLayout :month="requestedMonth" :switching="switching" :can-add="!!data && !sheet?.dirty && !sheet?.saving" @select="selectMonth" @open="openEditor">
    <template #month-actions>
      <MonthActions v-if="data && state" ref="actions" :key="month" :copy-from="copyFrom" :data="data" :state="state"
        :disabled="!!sheet?.dirty || !!sheet?.saving" @reload="refreshPlan" />
    </template>
    <p v-if="error" role="alert">{{ error }} <Button :label="$t('retry')" text @click="reload" /></p>
    <p v-else-if="!data || !state" role="status">{{ $t('loadingBudget') }}</p>
    <BudgetSheet v-else ref="sheet" :key="month" :switching="switching" v-model:quick="quick" :copy-from="copyFrom" @copy="actions?.openCopy($event)" :state="state" :data="data" v-model:expansion="expansion" v-model:view="view"
      @adding-category="showCategory" @open="openEditor" @reload="reload" />
    <BudgetEditor v-if="target && state" :state="state" :target="target" @created="showAdded" @close="target = undefined" @reload="reload" />
  </BudgetLayout>
</template>
