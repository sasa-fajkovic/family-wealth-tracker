<script setup lang="ts">
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { computed, ref, shallowRef, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, changeBudgetMonth, getBudgetMonth } from '../../api/client'
import { budgetFigures } from '../../utils/budgetPlan'
import type { BudgetMonthAction, BudgetMonth, BudgetState } from '../../types/budget'
import { budgetMoney, isMonth, monthName, shiftMonth } from '../../utils/budget'
import { formatMonth } from '../../utils/format'
import MonthPicker from '../ui/MonthPicker.vue'
import { copyGroups } from './copyGroups'
import CopyChecklist from './CopyChecklist.vue'

const confirmDanger = useDangerConfirm()
const props = defineProps<{ state: BudgetState; data: BudgetMonth; disabled: boolean; copyFrom?: string }>()
const emit = defineEmits<{ reload: [] }>()
const month = props.data.month
const label = monthName(month)
const recent = [3, 2, 1].map(n => shiftMonth(month, -n))
const latest = recent[2]
const kind = ref<'copy' | 'clear'>()
const from = ref(latest)
const carry = ref(false)
const saving = ref(false)
const conflict = ref(false)
const error = ref('')
const loading = ref(false)
const updating = ref(false)
const source = shallowRef<BudgetMonth>()
const groups = computed(() => source.value ? copyGroups(props.state, source.value, month) : [])
const selected = shallowRef(new Set<string>())
const preview = shallowRef<BudgetMonth>()
const empty = computed(() => !props.data.occurrences.length && !props.data.pockets.length)
const copying = computed(() => kind.value === 'copy')
const locked = computed(() => saving.value || conflict.value)
const action = computed<BudgetMonthAction | undefined>(() => {
  const base = { month, revision: props.state.revision }
  if (kind.value === 'clear') return { ...base, kind: 'clear' }
  if (!copying.value || source.value?.month !== from.value || !selected.value.size) return
  return { ...base, kind: 'copy', from: from.value, carry: carry.value, selected: [...selected.value] }
})
function open(value: 'copy' | 'clear', sourceMonth = props.copyFrom) {
  if (props.disabled || kind.value) return
  from.value = isMonth(sourceMonth) && sourceMonth < month ? sourceMonth : latest
  carry.value = false
  conflict.value = false
  kind.value = value
}
defineExpose({ openCopy: (from: string) => open('copy', from) })

function failed(cause: unknown) {
  conflict.value = cause instanceof ApiError && cause.status === 409
  error.value = conflict.value ? 'The budget changed. Reload it before continuing.'
    : cause instanceof Error ? cause.message : 'Could not update the budget.'
}
watch([copying, from], async ([active, start], _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  source.value = undefined
  preview.value = undefined
  selected.value = new Set()
  error.value = ''
  loading.value = active
  if (!active) return
  try {
    const data = await getBudgetMonth(start)
    if (!current) return
    source.value = data
    selected.value = new Set(groups.value.flatMap(g => g.items.map(i => i.id)))
  } catch (e) {
    if (current) failed(e)
  } finally {
    if (current) loading.value = false
  }
}, { flush: 'sync' })
watch(action, async (request, _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  updating.value = request?.kind === 'copy'
  if (request?.kind !== 'copy') {
    preview.value = undefined
    return
  }
  error.value = ''
  try {
    const data = await changeBudgetMonth(request, 'preview')
    if (current) preview.value = data
  } catch (e) {
    if (current) {
      preview.value = undefined
      failed(e)
    }
  } finally {
    if (current) updating.value = false
  }
}, { flush: 'sync' })
const ready = computed(() => !props.disabled && !locked.value && !!action.value && (!copying.value || (!!preview.value && !updating.value)))
async function apply() {
  if (!ready.value || !action.value) return
  const request = action.value
  if (request.kind === 'clear') {
    if (!await confirmDanger({
      title: `Clear the ${label} budget?`,
      message: `This removes the income, costs and pocket allocations planned for ${label}. Other months and recorded movements stay unchanged.`,
      action: 'Confirm clearing',
    })) return
  } else if (!empty.value || request.carry) {
    const change = empty.value ? `This copies your selection into ${label}.` : `This replaces the entire ${label} budget with your selection.`
    const scope = request.carry ? 'Recurring items and pocket amounts can also change in later months until the next scheduled change.' : 'Other months stay unchanged.'
    if (!await confirmDanger({
      title: empty.value ? `Carry items forward from ${label}?` : `Replace the ${label} budget?`,
      message: `${change} ${scope} Recorded movements stay unchanged.`,
      action: empty.value ? 'Copy and carry forward' : 'Replace budget',
    })) return
  }
  if (!ready.value || request !== action.value) return
  saving.value = true
  error.value = ''
  try {
    await changeBudgetMonth(request, 'apply')
    emit('reload')
  } catch (e) {
    failed(e)
  } finally {
    saving.value = false
  }
}
function figures(data: BudgetMonth) {
  const { income, costs, pockets, left } = budgetFigures(data)
  return [income, costs, pockets, left]
}
const before = computed(() => figures(props.data))
const after = computed(() => preview.value ? figures(preview.value) : [])
</script>

<template>
  <div class="plan-month-buttons" role="group" :aria-label="label + ' budget actions'">
    <Button label="Copy from month" severity="secondary" outlined icon="pi pi-copy" :disabled="disabled" @click="open('copy')" />
    <Button label="Clear month" severity="secondary" outlined icon="pi pi-trash" :disabled="disabled || empty"
      :title="empty ? 'This month is already empty' : 'Clear ' + label" @click="open('clear')" />
  </div>
  <Dialog v-if="kind" visible modal :header="copying ? 'Copy into ' + label : 'Clear ' + label + '?'"
    :draggable="false" :dismissable-mask="!saving" :closable="!saving" :close-on-escape="!saving"
    :style="{ width: copying ? '56rem' : '32rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="kind = undefined">
    <div class="month-confirm" :class="{ 'copy-panel': copying }">
      <div v-if="copying" class="copy-source" role="group" aria-label="Copy from">
        <strong>Copy from</strong>
        <div class="recent">
          <MonthPicker :month="from" label="Source month" :max="latest" @select="from = $event">
            <template #trigger="{ open: shown, toggle }">
              <button type="button" aria-label="Choose source month" :aria-expanded="shown" aria-haspopup="dialog"
                :aria-pressed="!recent.includes(from)" :disabled="locked" @click="toggle">
                <i class="pi pi-calendar" aria-hidden="true" />
                <span v-if="!recent.includes(from)">{{ formatMonth(from, 'short') }}</span>
                <span v-else class="earlier">Earlier</span>
                <i class="pi pi-chevron-down" aria-hidden="true" />
              </button>
            </template>
          </MonthPicker>
          <button v-for="m in recent" :key="m" type="button" :aria-pressed="m === from" :disabled="locked"
            @click="from = m">{{ formatMonth(m, 'short') }}</button>
        </div>
      </div>
      <p v-else>Remove income, costs and pocket allocations from <strong>{{ label }} only</strong>? One-off items will be deleted. Other months stay as they are.</p>
      <template v-if="copying">
        <p v-if="loading" role="status">Loading {{ monthName(from) }}…</p>
        <p v-else-if="source && !groups.length" role="status">This month has no entries to copy. Choose another month.</p>
        <CopyChecklist v-else-if="groups.length" :key="from" v-model="selected" :groups="groups" :disabled="locked" />
      </template>
      <div v-if="!copying || groups.length" class="copy-details">
        <table :aria-label="label + ' budget'" aria-live="polite" :aria-busy="updating">
          <thead><tr><th>{{ label }}</th><th v-if="!empty">Current</th><th v-if="copying">After copy</th></tr></thead>
          <tbody>
            <tr v-for="(row, i) in ['Income', 'Costs', 'Pockets', 'To allocate']" :key="row">
              <th scope="row">{{ row }}</th>
              <td v-if="!empty">{{ budgetMoney(before[i]) }}</td>
              <td v-if="copying">{{ after[i] == null ? '—' : budgetMoney(after[i]) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="copying && !empty" class="replace">This replaces the entire <strong>{{ label }}</strong> plan with the checked items.</p>
        <label v-if="copying" class="carry">
          <input v-model="carry" type="checkbox" :disabled="locked">
          <span>Carry recurring items and pocket amounts forward
            <small v-if="carry">Continue after {{ label }} until the next scheduled change. One-offs, moved payments and bills outside their normal cycle copy once.</small>
            <small v-else>Only {{ label }} will change. Weekly amounts follow the calendar.</small>
          </span>
        </label>
        <p>Balances and recorded pocket movements stay unchanged.</p>
        <p v-if="copying && !selected.size" role="status">Select at least one item to copy.</p>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <Button autofocus label="Cancel" severity="secondary" outlined :disabled="saving" @click="kind = undefined" />
      <Button v-if="conflict" label="Reload budget" @click="emit('reload')" />
      <Button v-else :label="copying ? 'Copy budget' : 'Clear month'" :severity="copying ? 'primary' : 'danger'"
        :loading="saving" :disabled="!ready" @click="apply" />
    </template>
  </Dialog>
</template>

<style scoped>
.plan-month-buttons { display: flex; align-items: center; gap: .45rem; }
.plan-month-buttons :deep(.p-button) { white-space: nowrap; }
.plan-month-buttons :deep(.p-button:last-child:enabled:hover) { color: var(--wt-danger); border-color: currentColor; }
.month-confirm { display: grid; gap: .8rem; font-size: .9rem; }
.month-confirm p, small { color: var(--wt-text-muted); line-height: 1.45; }
.month-confirm strong { color: var(--wt-text); }
.month-confirm [role=alert] { color: var(--wt-danger); }
.copy-panel { grid-template-columns: minmax(0, 1.35fr) minmax(20rem, 1fr); align-items: start; gap: 1.15rem; }
.copy-source, .month-confirm > p { grid-column: 1/-1; }
.copy-source { display: flex; align-items: center; gap: 1rem; }
.copy-source strong { flex: none; font-size: .88rem; font-weight: 600; }
.recent { display: flex; flex: 1; align-items: stretch; gap: .45rem; }
.recent > * { flex: 1; min-width: 0; }
.recent button { display: flex; align-items: center; justify-content: center; gap: .5rem; width: 100%; background: var(--wt-bg); border: 1px solid var(--wt-surface-border); border-radius: .55rem; min-height: 2.55rem; padding: .35rem; font-size: .85rem; font-weight: 600; }
.recent .pi { font-size: .85rem; }
.recent .pi-chevron-down { font-size: .65rem; }
.recent button:enabled:hover { background: var(--wt-hover); border-color: var(--wt-action); }
.recent button[aria-pressed=true], .recent button[aria-pressed=true]:enabled:hover { color: var(--wt-on-action); background: var(--wt-action); border-color: var(--wt-action); }
.copy-details { display: grid; min-width: 0; gap: .95rem; }
.copy-panel .copy-details { font-size: .82rem; }
.copy-panel .copy-details table { background: var(--wt-bg); border-collapse: separate; border-spacing: 0; border-radius: var(--wt-radius); padding: .4rem .6rem; }
.copy-panel tbody th, .copy-panel td { border-top: 1px solid var(--wt-surface-border); padding-block: .62rem; }
.copy-panel td:last-child { color: var(--wt-text); font-weight: 600; }
.copy-panel .replace { padding: .65rem .75rem; background: color-mix(in srgb, var(--wt-danger) 7%, var(--wt-surface)); border-radius: var(--wt-radius); color: var(--wt-text); }
.copy-panel [role=status] { color: var(--wt-text); }
.copy-panel .carry { font-size: .86rem; }
.copy-panel .carry input { margin-left: 0; }
table { width: 100%; font-variant-numeric: tabular-nums; font-size: .85rem; text-align: right; }
th, td { padding: .45rem .22rem; font-weight: 500; overflow-wrap: anywhere; }
th:first-child { text-align: left; }
thead { color: var(--wt-text-muted); }
tbody tr { border-top: 1px solid var(--wt-surface-border); }
tbody tr:last-child > * { font-weight: 650; }
.carry { display: flex; gap: .6rem; font-weight: 600; cursor: pointer; }
.carry input { width: 1.05rem; height: 1.05rem; flex: none; margin-top: .13rem; accent-color: var(--wt-action); }
.carry small { display: block; font-size: .82rem; font-weight: 400; margin-top: .22rem; }
@container (max-width: 72rem) {
  .plan-month-buttons { grid-column: 1/-1; justify-self: end; }
}
@container (max-width: 32rem) {
  .plan-month-buttons { justify-self: stretch; }
  .plan-month-buttons :deep(.p-button) { flex: auto; font-size: .82rem; padding-inline: .36rem; }
}
@media (max-width: 760px) {
  .copy-panel { grid-template-columns: 1fr; gap: .85rem; }
  .copy-source { display: grid; gap: .4rem; }
  .copy-details { gap: .75rem; }
  .copy-panel tbody th, .copy-panel td { padding-block: .36rem; }
}
@media (max-width: 520px) {
  .recent { gap: .25rem; }
  .recent button { font-size: .78rem; padding-inline: .15rem; gap: .22rem; }
  .recent .earlier, .recent button[aria-pressed=true] .pi { display: none; }
  .recent .wt-month-picker:has([aria-pressed="false"]) { flex: 0 0 2.8rem; }
}
@media (max-width: 420px) {
  table { table-layout: fixed; font-size: .78rem; }
}
</style>
