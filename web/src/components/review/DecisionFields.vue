<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import AllocationFields from './AllocationFields.vue'
import { getBudgetMonth } from '../../api/client'
import type { BudgetOccurrence } from '../../types/budget'
import type { Allocation, Decision, ReviewState, Source } from '../../types/review'
import { amountInput, budgetMoney, inputCents, isMonth } from '../../utils/budget'
import { formatDay, formatMonth } from '../../utils/format'
import { decisionNames, sourceCaption } from '../../utils/review'

const props = defineProps<{ source: Source; state: ReviewState; month: string; proposals?: Decision[] }>()
const model = defineModel<Decision>({ required: true })
const planMonth = ref(model.value.kind === 'occurrence' ? model.value.plan_month : props.source.date?.slice(0, 7) ?? props.month)
const plans = ref<BudgetOccurrence[]>([])
const loadError = ref('')
const retry = ref(0)
watch([planMonth, retry], async ([month], _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  plans.value = []
  loadError.value = ''
  if (!isMonth(month)) return
  try {
    const result = await getBudgetMonth(month)
    if (current) plans.value = result.occurrences
  } catch (e) {
    if (current) loadError.value = e instanceof Error ? e.message : 'Could not load planned items.'
  }
}, { immediate: true })
const peers = computed(() => props.state.ledger.sources.filter(s => s.id !== props.source.id))
const available = computed(() => {
  const claimed = new Set(peers.value.flatMap(s => s.matches.map(m => m.occurrence_id)))
  return plans.value.filter(r => !claimed.has(r.id) && directionMatches(r.bucket === 'income'))
})
function directionMatches(income: boolean) {
  const cents = props.source.amount_cents
  return cents === 0 || (cents !== null && (cents > 0) === income)
}
const manual = computed(() => {
  const claimed = new Set(peers.value.flatMap(s => {
    const d = s.decision
    const targets = d.kind === 'split' ? d.parts.map(p => p.target) : [d]
    return targets.flatMap(t => t.kind === 'manual_item' ? [t.item_id] : [])
  }))
  return props.state.ledger.manual.filter(m => !m.occurrence_id && !claimed.has(m.id) && directionMatches(m.bucket === 'income'))
})
const transfers = computed(() => peers.value.filter(s => !s.issue && s.account_id !== props.source.account_id &&
  props.source.amount_cents && s.amount_cents === -props.source.amount_cents &&
  (s.decision.kind === 'unreviewed' || (s.decision.kind === 'transfer' && s.decision.counterpart_id === props.source.id))))
const refunds = computed(() => peers.value.flatMap(s => {
  if (s.issue || !s.date || !props.source.date || s.date > props.source.date || s.amount_cents === null || s.amount_cents >= 0) return []
  const parts = s.decision.kind === 'split' ? s.decision.parts : [{ amount_cents: -s.amount_cents, target: s.decision }]
  return parts.flatMap((p, index) => {
    const d = p.target
    if (d.kind !== 'expense' && d.kind !== 'manual_item' && d.kind !== 'occurrence') return []
    const category = d.kind === 'expense' ? d.category : d.kind === 'occurrence' ? s.matches.find(m => m.occurrence_id === d.occurrence_id)?.category
      : props.state.ledger.manual.find(m => m.id === d.item_id)?.category
    return [{ key: s.id + ':' + index, id: s.id, index, label: `${sourceCaption(s)} · ${category ?? ''} · ${budgetMoney(p.amount_cents)}` }]
  })
}))
const allocKinds = computed(() => {
  const list: Allocation['kind'][] = ['occurrence', 'manual_item']
  if (directionMatches(true)) list.push('income')
  if (directionMatches(false)) list.push('expense')
  return list
})
const kinds = computed(() => {
  const list: Decision['kind'][] = ['unreviewed']
  if (!props.source.issue && props.source.activity !== 'investment') {
    if (props.source.activity !== 'refund' && props.source.activity !== 'funding') list.push(...allocKinds.value, 'split')
    if (props.source.activity !== 'refund' && props.source.amount_cents) list.push('transfer')
    if (props.source.activity !== 'funding' && (props.source.amount_cents ?? 0) > 0) list.push('refund')
  }
  list.push('excluded')
  return list
})
function allocation(kind: Allocation['kind']): Allocation {
  if (kind === 'occurrence') return { kind, occurrence_id: '', plan_month: planMonth.value }
  if (kind === 'manual_item') return { kind, item_id: '' }
  return { kind, category: '' }
}
const splitAmounts = ref<string[]>([])
function synchronizeAmounts() {
  if (model.value.kind === 'split') splitAmounts.value = model.value.parts.map(p => p.amount_cents ? amountInput(p.amount_cents) : '')
}
synchronizeAmounts()
function choose(kind: Decision['kind']) {
  if (kind === 'unreviewed' || kind === 'excluded') model.value = { kind }
  else if (kind === 'refund') model.value = { kind, original_id: '' }
  else if (kind === 'transfer') model.value = { kind, counterpart_id: '' }
  else if (kind === 'split') {
    model.value = { kind, parts: [newPart(), newPart()] }
    splitAmounts.value = ['', '']
  } else model.value = allocation(kind)
}
function newPart() {
  return { target: allocation(directionMatches(false) ? 'expense' : 'income'), amount_cents: 0 }
}
function editPart(index: number, patch: { amount_cents?: number; target?: Allocation }) {
  if (model.value.kind === 'split') model.value = { kind: 'split', parts: model.value.parts.map((p, i) => i === index ? { ...p, ...patch } : p) }
}
function updateAmount(i: number, amount: string) {
  splitAmounts.value[i] = amount
  let cents: number
  try { cents = inputCents(amount) } catch { cents = 0 }
  editPart(i, { amount_cents: cents })
}
function proposalLabel(d: Decision) {
  if (d.kind === 'occurrence') {
    const p = plans.value.find(r => r.id === d.occurrence_id)
    return p ? `${p.label} · ${p.date ? formatDay(p.date) : 'Unscheduled'} · ${budgetMoney(p.amount_cents)}` : `Planned item · ${formatMonth(d.plan_month, 'short')}`
  }
  if (d.kind === 'manual_item') {
    const m = props.state.ledger.manual.find(m => m.id === d.item_id)
    if (m) return `${m.label} · ${formatDay(m.date)} · ${budgetMoney(m.amount_cents)}`
  }
  const id = d.kind === 'transfer' ? d.counterpart_id : d.kind === 'refund' ? d.original_id : null
  const other = peers.value.find(s => s.id === id)
  return other ? sourceCaption(other) : d.kind === 'excluded' ? 'Investment activity' : decisionNames[d.kind]
}
function selectRefund(key: string) {
  const entry = refunds.value.find(r => r.key === key)
  if (entry) model.value = { kind: 'refund', original_id: entry.id, part: entry.index }
}
const isAllocation = (d: Decision): d is Allocation => ['occurrence', 'manual_item', 'income', 'expense'].includes(d.kind)
</script>

<template>
  <div class="wt-fields review-form">
    <div v-if="proposals?.length" class="grid gap-1">
      <strong class="text-sm">Suggested links and decisions</strong>
      <Button v-for="(proposal, i) in proposals" :key="i" severity="secondary" :label="`${decisionNames[proposal.kind]} · ${proposalLabel(proposal)}`"
        @click="model = proposal; if (proposal.kind === 'occurrence') planMonth = proposal.plan_month" />
    </div>
    <label>Classification
      <select :value="model.kind" @change="choose(($event.target as HTMLSelectElement).value as Decision['kind'])">
        <option v-for="kind in kinds" :key="kind" :value="kind">{{ decisionNames[kind] }}</option>
      </select>
    </label>
    <label v-if="model.kind === 'occurrence' || model.kind === 'split'">Plan month to match
      <input v-model="planMonth" type="month" required @change="model.kind === 'occurrence' && choose('occurrence')">
    </label>
    <p v-if="loadError" role="alert" class="review-error m-0">{{ loadError }} <Button text label="Retry" aria-label="Retry plans" @click="retry++" /></p>
    <AllocationFields v-if="isAllocation(model)" :model-value="model" :plans="available" :manual="manual" :month="planMonth" @update:model-value="value => model = value" />
    <template v-else-if="model.kind === 'transfer'">
      <label>Opposite booking
        <select :value="model.counterpart_id" required @change="model = { kind: 'transfer', counterpart_id: ($event.target as HTMLSelectElement).value }">
          <option value="" disabled>Choose the other account’s booking</option>
          <option v-for="s in transfers" :key="s.id" :value="s.id">{{ sourceCaption(s) }}</option>
        </select>
      </label>
      <p class="review-note m-0">{{ transfers.length ? 'Both legs are linked and contribute zero to household income and spending.' : 'Import an equal and opposite EUR booking on a different household account to link a transfer.' }}</p>
    </template>
    <template v-else-if="model.kind === 'refund'">
      <label>Original expense allocation
        <select required :value="model.original_id && model.original_id + ':' + (model.part ?? 0)" @change="selectRefund(($event.target as HTMLSelectElement).value)">
          <option value="" disabled>Choose the expense being refunded</option>
          <option v-for="r in refunds" :key="r.key" :value="r.key">{{ r.label }}</option>
        </select>
      </label>
      <p class="review-note m-0">The refund reduces the linked expense category in its booking month.</p>
    </template>
    <template v-else-if="model.kind === 'split'">
      <p class="review-note m-0">Allocation amounts must add up to {{ budgetMoney(Math.abs(source.amount_cents ?? 0)) }}.</p>
      <section v-for="(part, i) in model.parts" :key="i" class="wt-fields review-form wt-card p-3">
        <strong>Allocation {{ i + 1 }}</strong>
        <label>Allocation amount (€) <input :value="splitAmounts[i]" inputmode="decimal" required @input="updateAmount(i, ($event.target as HTMLInputElement).value)"></label>
        <label>Allocation target <select :value="part.target.kind" @change="editPart(i, {target: allocation(($event.target as HTMLSelectElement).value as Allocation['kind'])})">
          <option v-for="kind in allocKinds" :key="kind" :value="kind">{{ decisionNames[kind] }}</option>
        </select></label>
        <AllocationFields :model-value="part.target" :plans="available" :manual="manual" :month="planMonth" @update:model-value="value => editPart(i, {target:value})" />
        <Button v-if="model.parts.length > 2" text severity="danger" label="Remove allocation" @click="model = { kind: 'split', parts: model.parts.filter((_, n) => n !== i) }; splitAmounts.splice(i, 1)" />
      </section>
      <Button label="Add allocation" icon="pi pi-plus" severity="secondary" outlined @click="model = { kind: 'split', parts: [...model.parts, newPart()] }; splitAmounts.push('')" />
    </template>
    <p v-if="model.kind === 'occurrence' || model.kind === 'manual_item'" class="review-note m-0">The booking supplies the actual amount and date for the selected item. It counts once.</p>
  </div>
</template>
