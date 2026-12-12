<script setup lang="ts">
import ChoiceField from '../ui/ChoiceField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import { computed, provide, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, editReview, getReviewState } from '../../api/client'
import { reviewChanged } from '../../composables/useReview'
import type { BudgetBucket } from '../../types/budget'
import type { Change, Decision, MonthReview, ReviewState, ReviewTarget } from '../../types/review'
import { amountInput, budgetGroups, budgetMoney, inputCents } from '../../utils/budget'
import { formatDay } from '../../utils/format'
import { sourceCaption } from '../../utils/review'
import DecisionFields from './DecisionFields.vue'
import ObservedAmount from './ObservedAmount.vue'

const props = defineProps<{ report: MonthReview; target: ReviewTarget }>()
const emit = defineEmits<{ close: []; reload: [] }>()
const row = props.target.kind === 'occurrence' ? props.target.row : undefined
const category = props.target.kind === 'category' ? props.target.category : undefined
const item = props.target.kind === 'item' ? props.target.item : undefined
const source = props.target.kind === 'source' ? props.target.source : undefined
const value = category?.total_cents ?? item?.amount_cents ?? row?.actual?.amount_cents ?? row?.amount_cents
const amount = ref(value != null ? amountInput(value) : '')
const date = ref(item?.date ?? row?.actual?.date ?? row?.date ?? '')
const name = ref(item?.label ?? '')
const categoryName = ref(category?.category ?? item?.category ?? '')
const bucket = ref<BudgetBucket>(item?.bucket ?? 'flexible')
const mode = ref<'total' | 'items'>(category?.mode ?? 'total')
const intent = props.target.kind === 'category' ? props.target.intent : undefined
const complete = ref(intent ? intent === 'finish' : category?.complete ?? false)
const covered = ref([...(category?.covered_occurrence_ids ?? [])])
const eligible = computed(() => props.report.occurrences.filter(r => r.bucket === 'flexible' && r.category === categoryName.value.trim()))
const approximate = ref(category?.approximate ?? false)
const decision = ref<Decision>(source?.decision ?? { kind: 'unreviewed' })
const ledger = ref<ReviewState>()
const error = ref('')
const busy = ref(false)
const stale = ref(false)
const id = item?.manual_id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
const title = computed(() => intent === 'finish' ? 'Finish itemized review' : intent === 'reopen' ? 'Reopen itemized review' : row?.label ?? source?.label ?? (props.target.kind === 'category' ? 'Flexible category total' : item ? 'Edit manual item' : 'New manual item'))
async function loadLedger() {
  if (!source) return
  try { ledger.value = await getReviewState(); error.value = '' }
  catch (e) { error.value = e instanceof Error ? e.message : 'Could not load matching records.' }
}
onMounted(loadLedger)
function change(): Change {
  if (row) return { kind: 'occurrence', occurrence_id: row.id, plan_month: props.report.month, amount_cents: inputCents(amount.value), date: date.value }
  if (source) return { kind: 'classify', source_id: source.id, decision: decision.value }
  if (props.target.kind === 'category') return {
    kind: 'category', month: props.report.month, category: categoryName.value.trim(), mode: mode.value,
    total_cents: mode.value === 'total' ? inputCents(amount.value) : category?.total_cents ?? null,
    approximate: approximate.value, complete: complete.value, covered_occurrence_ids: covered.value.filter(id => eligible.value.some(r => r.id === id)),
  }
  return { kind: 'item', id, label: name.value.trim(), category: categoryName.value.trim(), bucket: bucket.value, amount_cents: inputCents(amount.value), date: date.value }
}
async function save(undo = false) {
  if (busy.value || stale.value) return
  error.value = ''
  busy.value = true
  try {
    const update: Change = undo ? row ? { kind: 'undo_occurrence', occurrence_id: row.id } : { kind: 'undo_item', id } : change()
    await editReview(props.report.revision, update)
    emit('close')
    reviewChanged()
  } catch (e) {
    stale.value = e instanceof ApiError && e.status === 409
    error.value = stale.value ? 'The plan or review changed. Reload this month and reapply your edit.' : e instanceof Error ? e.message : 'Could not save your edit.'
  } finally { busy.value = false }
}

provide('choicesLocked', computed(() => busy.value || stale.value))
</script>

<template>
  <Dialog :visible="true" modal :header="title" :closable="!busy" :close-on-escape="!busy" :draggable="false"
    :style="{ width: '33rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="v => { if (!v && !busy) emit('close') }">
    <form id="review-edit" @submit.prevent="save()">
      <fieldset class="wt-fields review-form m-0 p-0 border-0 min-w-0" :disabled="busy || stale">
        <template v-if="source">
          <p class="review-note m-0">{{ sourceCaption(source) }} · {{ source.owner_id }}</p>
          <p v-if="source.issue" class="review-error m-0">{{ source.issue }}</p>
          <DecisionFields v-if="ledger" v-model="decision" :state="ledger" :source="source" :month="report.month" />
          <p v-else-if="error" class="review-error m-0" role="alert">{{ error }} <Button label="Retry" aria-label="Retry matching records" text @click="loadLedger" /></p>
          <span v-else role="status">Loading matching records…</span>
        </template>
        <template v-else-if="target.kind === 'category'">
          <SuggestionField label="Category" v-model="categoryName" required :readonly="!!category" />
          <ChoiceField label="Count toward spending" v-model="mode"
            :options="[{ value: 'total', label: 'Entered monthly total' }, { value: 'items', label: 'Itemized bookings and manual items' }]" />
          <template v-if="mode === 'total'">
            <label>Monthly total (€) <input v-model="amount" required inputmode="decimal"></label>
            <label class="!flex items-center gap-2"><input v-model="approximate" type="checkbox"> Approximate amount</label>
          </template>
          <template v-else>
            <label class="!flex items-center gap-2"><input v-model="complete" type="checkbox"> Itemized review complete</label>
            <p class="review-note m-0">{{ complete ? 'Closing confirms that all details are recorded. An empty list records an explicit zero.' : 'The category stays open for more detail. An empty list has an unknown actual.' }}</p>
          </template>
          <fieldset v-if="eligible.length && (mode === 'total' || complete)" class="wt-fields review-form min-w-0 m-0 border-0 p-0">
            <legend class="text-sm font-semibold">Planned estimates covered by this category</legend>
            <p class="review-note m-0">{{ mode === 'total' ? 'Select the estimates this total resolves. Unchecked bills still need confirmation. Their recorded amounts are already included in the monthly total.' : 'Select estimates covered by the completed itemization. Confirm each remaining bill separately.' }}</p>
            <label v-for="r in eligible" :key="r.id" class="!flex items-center gap-2">
              <input v-model="covered" type="checkbox" :value="r.id">{{ r.label }} · {{ budgetMoney(r.amount_cents) }} · {{ r.date ? formatDay(r.date) : 'Unscheduled' }}
            </label>
          </fieldset>
          <p class="review-note m-0">Itemized details total <ObservedAmount :cents="category?.itemized_cents ?? null" />. {{ mode === 'total' ? 'Enter the entire category’s spending for this month, including every individual expense already recorded here.' : 'Only the individual details count toward spending.' }}</p>
        </template>
        <template v-else>
          <p v-if="row" class="review-note m-0">Planned {{ budgetMoney(row.amount_cents) }} · {{ row.date ? formatDay(row.date) : 'Unscheduled' }}<span v-if="row.confidence"> · {{ row.confidence }} date</span></p>
          <template v-else>
            <label>Name <input v-model="name" required></label>
            <SuggestionField label="Category" v-model="categoryName" required />
            <ChoiceField label="Budget group" v-model="bucket"
              :options="Object.entries(budgetGroups).map(([value, label]) => ({ value, label }))" />
          </template>
          <label>Actual amount (€) <input v-model="amount" inputmode="decimal" required></label>
          <label>Booking date <input v-model="date" type="date" required></label>
          <p v-if="item?.source_id || row?.actual?.source_id" class="review-note m-0">Saving a manual correction returns the matched statement booking to review.</p>
        </template>
      </fieldset>
      <p v-if="error && (!source || ledger)" class="review-error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <div class="flex flex-wrap gap-2 justify-end w-full">
        <Button v-if="row?.actual || item" :label="row ? 'Undo confirmation' : 'Remove manual item'" severity="danger" text class="mr-auto" :disabled="busy || stale" @click="save(true)" />
        <Button label="Cancel" severity="secondary" outlined :disabled="busy" @click="emit('close')" />
        <Button v-if="stale" label="Reload review" @click="emit('reload')" />
        <Button v-else label="Save" type="submit" form="review-edit" :disabled="busy || (!!source && !ledger)" />
      </div>
    </template>
  </Dialog>
</template>
