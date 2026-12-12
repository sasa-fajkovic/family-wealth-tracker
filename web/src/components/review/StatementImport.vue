<script setup lang="ts">
import ChoiceField from '../ui/ChoiceField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import { computed, provide, onMounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, applyStatement, getPersons, getReviewState, previewStatement } from '../../api/client'
import { reviewChanged } from '../../composables/useReview'
import type { Person } from '../../types'
import type { Choice, Decision, PreviewRow, Provider, ReviewState, StatementPreview, StatementUpload } from '../../types/review'
import { formatDay } from '../../utils/format'
import { decisionLabel, incompleteDecision, sourceAmount } from '../../utils/review'
import DecisionFields from './DecisionFields.vue'
import ObservedAmount from './ObservedAmount.vue'

const props = defineProps<{ month: string }>()
const emit = defineEmits<{ close: []; applied: [result: { count: number; months: string[] }] }>()
const provider = ref<Provider | ''>('')
const owner = ref('')
const account = ref('')
const file = shallowRef<File>()
const people = ref<Person[]>([])
const state = shallowRef<ReviewState>()
const preview = shallowRef<StatementPreview>()
const upload = shallowRef<StatementUpload>()
const choices = ref<Record<number, Choice>>({})
const editing = ref<number>()
const page = ref(0)
const filter = ref('all')
const bulkKind = ref<'expense' | 'income'>('expense')
const bulkCategory = ref('')
const busy = ref(false)
const loading = ref(false)
const stale = ref(false)
const error = ref('')
const bulkMessage = ref('')
const statusNames: Record<PreviewRow['status'], string> = {
  new: 'New', duplicate: 'Duplicate', ambiguous: 'Possible duplicate', conflict: 'Changed transaction', unsupported: 'Needs investigation',
}
const filtered = computed(() => (preview.value?.rows ?? []).filter(r => filter.value === 'all' || r.status === filter.value))
const visible = computed(() => filtered.value.slice(page.value * 20, (page.value + 1) * 20))
const selected = computed(() => Object.values(choices.value).filter(c => c.action !== 'skip').length)
const ownerName = computed(() => people.value.find(p => p.id === owner.value)?.name ?? owner.value)
const accounts = computed(() => [...new Set(state.value?.ledger.imports.filter(i => i.provider === provider.value && i.owner_id === owner.value).map(i => i.account_id))])
async function references() {
  loading.value = true
  error.value = ''
  try { [people.value, state.value] = await Promise.all([getPersons(), getReviewState()]) }
  catch (e) { error.value = e instanceof Error ? e.message : 'Could not load owners or accounts.' }
  finally { loading.value = false }
}
onMounted(references)
async function inspect() {
  if (busy.value || !provider.value || !file.value) return
  busy.value = true
  error.value = ''
  try {
    if (file.value.size > 5 * 1024 * 1024) throw new Error('Choose a CSV file no larger than 5 MiB.')
    const input = { provider: provider.value, owner_id: owner.value, account_id: account.value.trim(), csv: await file.value.text() }
    const [result, context] = await Promise.all([previewStatement(input), getReviewState()])
    if (context.revision !== result.revision) throw new Error('Review changed during preview. Preview the file again.')
    upload.value = input
    state.value = context
    preview.value = result
    choices.value = Object.fromEntries(result.rows.map(r => [r.row, {
      row: r.row, action: r.status === 'conflict' || r.status === 'ambiguous' ? 'skip' : 'accept',
    }]))
    editing.value = undefined
    filter.value = 'all'
    page.value = 0
    stale.value = false
    bulkMessage.value = ''
  } catch (e) { error.value = e instanceof Error ? e.message : 'Could not preview the file.' }
  finally { busy.value = false }
}
function setAction(row: PreviewRow, action: Choice['action']) {
  choices.value[row.row] = { row: row.row, action }
  editing.value = undefined
}
function editable(row: PreviewRow) {
  const action = choices.value[row.row].action
  return action !== 'skip' && !(action === 'accept' && (row.status === 'duplicate' || row.status === 'ambiguous'))
}
function classify(row: number, decision: Decision) {
  choices.value[row] = { ...choices.value[row], decision }
}
function bulkEligibleType(r: PreviewRow) {
  if (/transfer|funding|top[ -]?up|deposit|withdrawal/i.test(r.type)) return false
  return bulkKind.value === 'expense' ? /card|mastercard|maestro|visa/i.test(r.type)
    : /interest|dividend|salary|payroll/i.test(r.type)
}
function bulk() {
  const category = bulkCategory.value.trim()
  if (!category || !preview.value) return
  const matching = preview.value.rows.filter(r => r.status === 'new' && r.activity === 'cash' && bulkEligibleType(r) && !r.proposals.length && !r.issue &&
    ((bulkKind.value === 'expense' && (r.amount_cents ?? 0) < 0) || (bulkKind.value === 'income' && (r.amount_cents ?? 0) > 0)) &&
    choices.value[r.row].action === 'accept' && !choices.value[r.row].decision)
  for (const r of matching) classify(r.row, { kind: bulkKind.value, category })
  bulkMessage.value = `Set ${matching.length} new bookings to ${category}.`
}
async function apply() {
  if (busy.value || !preview.value || !upload.value || stale.value || preview.value.already_applied || !selected.value) return
  const unfinished = preview.value.rows.find(r => {
    const c = choices.value[r.row]
    return (c.decision && incompleteDecision(c.decision)) ||
      (c.action === 'replace' && r.existing && r.existing.decision.kind !== 'unreviewed' && !c.decision)
  })
  if (unfinished) {
    filter.value = 'all'
    page.value = Math.floor(preview.value.rows.indexOf(unfinished) / 20)
    editing.value = unfinished.row
    error.value = `Finish the classification for row ${unfinished.row} before applying.`
    return
  }
  busy.value = true
  error.value = ''
  try {
    await applyStatement(upload.value, preview.value, Object.values(choices.value))
    const accepted = preview.value.rows.filter(r => choices.value[r.row].action !== 'skip')
    const months = [...new Set(accepted.flatMap(r => r.date ? [r.date.slice(0, 7)] : []))].sort()
    emit('applied', { count: accepted.length, months })
    emit('close')
    reviewChanged()
  } catch (e) {
    stale.value = e instanceof ApiError && e.status === 409
    error.value = stale.value ? 'The ledger or plan changed. Preview again to reset the choices, then review the rows before applying.' : e instanceof Error ? e.message : 'Could not apply the statement.'
  } finally { busy.value = false }
}
function back() {
  preview.value = undefined
  upload.value = undefined
  file.value = undefined
  error.value = ''
}

const filterOptions = computed(() => {
  const rows = preview.value?.rows ?? []
  return [
    { value: 'all', label: 'All (' + rows.length + ')' },
    ...Object.entries(statusNames).map(([value, name]) => ({ value, label: name + ' (' + rows.filter(r => r.status === value).length + ')' })),
  ]
})

function rowActions(row: PreviewRow) {
  const options: { value: Choice['action']; label: string }[] = []
  if (row.status !== 'conflict') {
    const reuse = row.status === 'ambiguous' || row.status === 'duplicate'
    options.push({ value: 'accept', label: reuse ? 'Reuse saved booking' : 'Import booking' })
  }
  options.push({ value: 'skip', label: 'Skip this row' })
  if (row.status === 'ambiguous') options.push({ value: 'additional', label: 'Record an additional identical booking' })
  if (row.status === 'conflict') options.push({ value: 'replace', label: 'Replace saved booking facts' })
  return options
}

provide('choicesLocked', computed(() => busy.value || stale.value))
</script>

<template>
  <Dialog :visible="true" modal header="Import statement" :closable="!busy" :close-on-escape="!busy" :draggable="false"
    :style="{ width: preview ? '54rem' : '34rem', maxWidth: '96vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="v => { if (!v && !busy) emit('close') }">
    <form v-if="!preview" id="statement-inspect" @submit.prevent="inspect">
      <fieldset :disabled="busy || loading" class="wt-fields review-form m-0 p-0 border-0 min-w-0">
        <p class="review-note m-0">Your CSV goes to this WealthTrack server for preview. You choose which bookings to keep.</p>
        <ChoiceField label="Statement format" v-model="provider"
          :options="[{ value: 'n26', label: 'N26 personal activity CSV' }, { value: 'tr', label: 'Trade Republic partial activity CSV' }]" required placeholder="Choose a provider" :disabled="loading" />
        <ChoiceField label="Account owner" v-model="owner"
          :options="people.map(p => ({ label: p.name, value: p.id }))" required placeholder="Choose an owner" :disabled="loading" />
        <p v-if="!loading && state && !people.length" class="review-note m-0">Create a person in Admin before importing an account.</p>
        <SuggestionField label="Account identifier" v-model="account" required pattern="[a-z0-9][a-z0-9\-]*" :options="accounts" placeholder="e.g. household-current" />
        <p class="review-note m-0">Reuse this identifier for later exports from the same account. Use lowercase letters, digits and hyphens.</p>
        <label>Statement CSV <input required type="file" accept=".csv,text/csv" @change="file = ($event.target as HTMLInputElement).files?.[0]"></label>
        <p v-if="provider === 'tr'" class="review-note m-0">The partial activity format includes UTC datetime and transaction ID. Holdings and cash balances require separate records.</p>
        <p v-if="provider === 'n26'" class="review-note m-0">Use the personal activity export with Booking Date, Value Date and Amount (EUR) columns.</p>
      </fieldset>
    </form>
    <template v-else>
      <p class="m-0 font-semibold review-break">{{ file?.name }} · {{ ownerName }} · {{ account }}</p>
      <p class="review-note mt-1">{{ preview.coverage === 'partial' ? 'Trade Republic partial activity' : 'N26 activity export' }} · Cash balance unknown</p>
      <p v-if="preview.already_applied" role="status" class="wt-card p-3">This file was already applied. Its saved bookings and later corrections are preserved. Edit a booking in Monthly review to change its classification.</p>
      <template v-if="!preview.already_applied">
        <details class="wt-card p-3 mb-3">
          <summary class="cursor-pointer">Categorize similar new bookings</summary>
          <div class="wt-fields review-form mt-3">
            <p class="review-note m-0">Groups new card purchases or clearly labeled income. Bookings with suggested links, transfer types or existing decisions stay outside the group.</p>
            <ChoiceField label="Booking direction" v-model="bulkKind"
              :options="[{ value: 'expense', label: 'Card purchases · Flexible expenses' }, { value: 'income', label: 'Payroll, interest and dividends' }]" />
            <SuggestionField label="Bulk category" v-model="bulkCategory" />
            <Button label="Set category on eligible bookings" severity="secondary" :disabled="!bulkCategory.trim() || busy || stale" @click="bulk" />
            <p v-if="bulkMessage" role="status" class="m-0">{{ bulkMessage }}</p>
          </div>
        </details>
      </template>
      <ChoiceField class="wt-fields review-field" label="Show bookings" v-model="filter"
        :options="filterOptions" @update:model-value="page = 0; editing = undefined" />
      <p v-if="!visible.length" class="review-note">No bookings match this filter.</p>
      <article v-for="r in visible" :key="r.row" class="wt-card p-3 my-2 review-break" :aria-label="`Statement row ${r.row}`">
        <div class="flex flex-wrap gap-2 justify-between"><strong>{{ r.label }}</strong><strong>{{ sourceAmount(r) }}</strong></div>
        <div class="review-note">Row {{ r.row }} · {{ r.date ? formatDay(r.date) : 'Undated' }} · {{ r.type }} · {{ statusNames[r.status] }}</div>
        <div v-if="r.reference" class="review-note">{{ r.reference }}</div>
        <div v-if="r.transaction_id" class="review-note">Transaction {{ r.transaction_id }}</div>
        <p v-if="r.issue" class="review-error text-sm">{{ r.issue }}</p>
        <p v-if="r.existing" class="review-note">Existing booking · {{ r.existing.label }} · {{ r.existing.date ? formatDay(r.existing.date) : 'Undated' }} · <ObservedAmount :cents="r.existing.amount_cents" /> · {{ decisionLabel(r.existing.decision) }}</p>
        <template v-if="!preview.already_applied">
          <ChoiceField class="wt-fields review-field mt-2" label="Row action" :model-value="choices[r.row].action"
            :options="rowActions(r)" @update:model-value="setAction(r, $event)" />
          <div v-if="choices[r.row].action === 'replace' && r.existing && r.existing.decision.kind !== 'unreviewed' && !choices[r.row].decision" class="my-2">
            <p class="review-note">Choose what happens to the saved classification when replacing these booking facts.</p>
            <Button text label="Keep previous classification" @click="classify(r.row, r.existing.decision)" />
            <Button text label="Return to unresolved" @click="classify(r.row, {kind:'unreviewed'})" />
          </div>
          <div v-if="editable(r)" class="mt-2">
            <div class="flex flex-wrap justify-between items-center gap-2">
              <small>{{ decisionLabel(choices[r.row].decision ?? { kind: 'unreviewed' }) }}<span v-if="r.proposals.length"> · {{ r.proposals.length }} suggested {{ r.proposals.length === 1 ? 'decision' : 'decisions' }}</span></small>
              <Button text :disabled="busy || stale" :label="editing === r.row ? 'Close choices' : 'Review choices'" @click="editing = editing === r.row ? undefined : r.row" />
            </div>
            <fieldset v-if="editing === r.row && state" class="min-w-0 border-0 m-0 p-0" :disabled="busy || stale">
              <DecisionFields :source="r" :state="state" :month="props.month" :proposals="r.proposals" :model-value="choices[r.row].decision ?? { kind: 'unreviewed' }" @update:model-value="d => classify(r.row, d)" />
            </fieldset>
          </div>
        </template>
      </article>
      <div v-if="filtered.length > 20" class="flex flex-wrap gap-2 items-center">
        <Button text label="Previous rows" :disabled="page === 0" @click="page--" /><span>{{ page + 1 }} / {{ Math.ceil(filtered.length / 20) }}</span>
        <Button text label="Next rows" :disabled="(page + 1) * 20 >= filtered.length" @click="page++" />
      </div>
      <p v-if="!preview.already_applied" class="review-note">{{ selected }} of {{ preview.rows.length }} rows selected. Skipped rows stay omitted from this file.</p>
    </template>
    <p v-if="error" class="review-error" role="alert">{{ error }}</p>
    <template #footer>
      <div class="flex gap-2 flex-wrap justify-end w-full">
        <Button v-if="preview && !preview.already_applied" label="Change file" severity="secondary" text class="mr-auto" :disabled="busy" @click="back" />
        <Button :label="preview?.already_applied ? 'Close' : 'Cancel'" severity="secondary" outlined :disabled="busy" @click="emit('close')" />
        <Button v-if="!state && !loading" label="Retry" aria-label="Retry owners" text @click="references" />
        <Button v-else-if="!preview" label="Preview statement" type="submit" form="statement-inspect" :disabled="busy || loading || !state" />
        <Button v-else-if="stale" label="Preview again" :disabled="busy" @click="inspect" />
        <Button v-else-if="!preview.already_applied" :label="busy ? 'Applying…' : 'Apply selected rows'" :disabled="busy || selected === 0" @click="apply" />
      </div>
    </template>
  </Dialog>
</template>
