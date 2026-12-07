<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import Button from 'primevue/button'
import { ApiError, editReview, getMonthReview } from '../api/client'
import ObservedAmount from '../components/review/ObservedAmount.vue'
import ReviewEditor from '../components/review/ReviewEditor.vue'
import StatementImport from '../components/review/StatementImport.vue'
import '../components/review/review.css'
import MetricCard from '../components/ui/MetricCard.vue'
import PageShell from '../components/ui/PageShell.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import MonthPicker from '../components/ui/MonthPicker.vue'
import SectionTabs from '../components/ui/SectionTabs.vue'
import { usePlanningMonth } from '../composables/useBudgetMonth'
import { reviewChanged, reviewVersion } from '../composables/useReview'
import type { MonthReview, ReviewOccurrence, ReviewTarget } from '../types/review'
import { budgetGroups, budgetMoney, monthName } from '../utils/budget'
import { formatDay } from '../utils/format'
import { confirmedProgress, decisionLabel, providerNames, sourceAmount } from '../utils/review'

const { month, selectMonth } = usePlanningMonth()
const report = shallowRef<MonthReview>()
const target = shallowRef<ReviewTarget | 'import'>()
const error = ref('')
const actionError = ref('')
const saving = ref('')
const retry = ref(0)
const notice = ref<{ count: number; months: string[] }>()
watch(month, () => { notice.value = undefined })
const filter = ref<'all' | 'unreviewed'>('all')
const slice = ref(0)
let epoch = 0
let refreshPending = false
let opener = ''
const metrics = { income_cents: 'Income', fixed_cents: 'Fixed costs', flexible_cents: 'Flexible spending', remaining_cents: 'What’s left' }
const sources = computed(() => (report.value?.sources ?? []).filter(s => filter.value === 'all' || s.decision.kind === filter.value))
const categories = computed(() => [...new Set([...(report.value?.categories.map(c => c.category) ?? []), ...(report.value?.occurrences.map(r => r.category) ?? [])])])
const plannedById = computed(() => new Map(report.value?.occurrences.map(r => [r.id, r])))
const manualBySource = computed(() => {
  const links = new Map<string, MonthReview['actuals']>()
  for (const a of report.value?.actuals ?? []) {
    if (!a.source_id || !a.manual_id || a.occurrence_id || a.refund_of) continue
    const list = links.get(a.source_id) ?? []
    list.push(a)
    links.set(a.source_id, list)
  }
  return links
})
const progress = computed(() => confirmedProgress(report.value?.occurrences ?? []))
const totalCategories = computed(() => new Set(report.value?.categories.filter(c => c.mode === 'total').map(c => c.category)))
watch([month, retry], async ([selected], _, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  epoch++
  target.value = undefined
  saving.value = ''
  report.value = undefined
  error.value = ''
  actionError.value = ''
  slice.value = 0
  try {
    const result = await getMonthReview(selected)
    if (!current) return
    if (result.month !== selected) throw new Error('The server returned a different month.')
    report.value = result
  } catch (e) { if (current) error.value = e instanceof Error ? e.message : 'Could not load this review.' }
}, { immediate: true, flush: 'sync' })
watch([reviewVersion, target], ([version, editor], [previous]) => {
  if (version !== previous) refreshPending = true
  if (refreshPending && !editor) { refreshPending = false; retry.value++ }
}, { flush: 'sync' })
watch([target, report, error], async ([editor, data, failure]) => {
  if (!opener || editor || (!data && !failure)) return
  await nextTick()
  const trigger = document.querySelector<HTMLElement>(`[data-review-opener="${CSS.escape(opener)}"]`)
  const fallback = document.querySelector<HTMLElement>('[data-month-trigger]')
  const focusTarget = trigger || fallback
  focusTarget?.focus()
  opener = ''
}, { flush: 'post' })
function occurrenceName(r: ReviewOccurrence) {
  return r.scheduled_month === r.month ? r.label : `${r.label} from ${monthName(r.scheduled_month)}`
}
function open(editor: ReviewTarget | 'import', event: Event) {
  opener = (event.currentTarget as HTMLElement)?.dataset.reviewOpener ?? ''
  target.value = editor
}
function reload() { target.value = undefined; retry.value++ }
async function confirm(row: ReviewOccurrence) {
  if (!report.value || saving.value || !row.date) return
  const started = epoch
  saving.value = row.id
  actionError.value = ''
  try {
    await editReview(report.value.revision, { kind: 'occurrence', occurrence_id: row.id, plan_month: month.value, date: row.date, amount_cents: row.amount_cents })
    reviewChanged()
  } catch (e) {
    if (started === epoch) actionError.value = e instanceof ApiError && e.status === 409
      ? 'The plan or review changed. Reload this month before confirming.' : e instanceof Error ? e.message : 'Could not confirm this item.'
  } finally { if (started === epoch) saving.value = '' }
}
</script>

<template>
  <PageShell>
      <PageHeader title="Budget">
        <template #actions><MonthPicker :month="month" label="Budget month" @select="selectMonth" /></template>
      </PageHeader>
      <SectionTabs />
      <p v-if="error" role="alert" class="review-error">{{ error }} <Button label="Retry" text @click="reload" /></p>
      <p v-else-if="!report" role="status">Loading review…</p>
      <template v-else>
        <div class="flex flex-wrap justify-end gap-2 mb-3">
          <Button label="Import statement" icon="pi pi-file-import" data-review-opener="import" @click="open('import', $event)" />
          <Button label="Manual item" severity="secondary" icon="pi pi-plus" data-review-opener="item" @click="open({kind:'item'}, $event)" />
        </div>
        <div v-if="notice" class="wt-card p-3 mb-3 flex flex-wrap items-center gap-2">
          <span role="status">Applied {{ notice.count }} statement {{ notice.count === 1 ? 'row' : 'rows' }}.</span>
          <label v-if="notice.months.some(m => m !== month)" class="wt-fields review-field">Review a booking month
            <select :value="notice.months.includes(month) ? month : ''" @change="selectMonth(($event.target as HTMLSelectElement).value)">
              <option value="" disabled>Choose month</option><option v-for="m in notice.months" :key="m" :value="m">{{ monthName(m) }}</option>
            </select>
          </label>
        </div>
        <section class="wt-metrics grid-cols-2 lg:grid-cols-4 mb-2" aria-label="Monthly planned and recorded amounts">
          <MetricCard v-for="(label, key) in metrics" :key="key" :label="label" value="—" :note="`Planned ${budgetMoney(report.totals.planned[key])}`"
            :tone="key === 'remaining_cents' && (report.totals.confirmed[key] ?? 0) < 0 ? 'negative' : 'neutral'">
            <template #value><ObservedAmount :cents="report.totals.confirmed[key]" /></template>
          </MetricCard>
        </section>
        <p class="review-note mt-2 mb-5">Still open: {{ report.unresolved_occurrences }} planned {{ report.unresolved_occurrences === 1 ? 'item' : 'items' }} · {{ report.unresolved_sources }} statement {{ report.unresolved_sources === 1 ? 'booking' : 'bookings' }} · {{ report.unresolved_categories }} flexible {{ report.unresolved_categories === 1 ? 'category' : 'categories' }}</p>
        <datalist id="review-category-names"><option v-for="name in categories" :key="name" :value="name" /></datalist>
        <p v-if="actionError" class="review-error" role="alert">{{ actionError }} <Button text label="Reload review" @click="reload" /></p>
        <section class="wt-card mb-4 p-4" aria-label="Planned items">
          <h2 class="text-lg m-0">Planned items</h2>
          <p v-if="report.occurrences.length" class="review-note mb-1" data-testid="review-progress">{{ progress.label }}</p>
          <p v-else class="review-note">No planned items this month.</p>
          <article v-for="r in report.occurrences" :key="r.id" class="review-line" :data-review-occurrence="r.id">
            <div class="review-break min-w-0">
              <strong>{{ r.label }}</strong>
              <div class="review-note">{{ r.category }} · {{ r.date ? formatDay(r.date) : 'Unscheduled' }}<span v-if="r.confidence"> · {{ r.confidence }} date</span><span v-if="r.scheduled_month !== r.month"> · From {{ monthName(r.scheduled_month) }}</span></div>
              <small v-if="r.actual">{{ r.actual.source_id ? 'Statement match' : 'Manual confirmation' }} · {{ formatDay(r.actual.date) }}</small>
              <small v-else>{{ r.covered_by_category ? 'Covered by category review' : 'Awaiting confirmation' }}</small>
            </div>
            <div class="review-values"><span>Plan {{ budgetMoney(r.amount_cents) }}</span><strong>Actual <ObservedAmount :cents="r.actual?.amount_cents ?? null" /></strong><small v-if="r.actual">Variance <ObservedAmount :cents="r.variance_cents" /></small></div>
            <div class="flex flex-wrap gap-1">
              <Button v-if="!r.actual && r.date" label="Confirm as planned" :aria-label="`Confirm as planned: ${occurrenceName(r)}`" :disabled="!!saving" @click="confirm(r)" />
              <Button :label="r.actual ? 'Correct' : 'Enter actual'" severity="secondary" outlined :aria-label="`${r.actual ? 'Correct' : 'Enter actual'}: ${occurrenceName(r)}`" :data-review-opener="r.id"
                :disabled="!!saving" @click="open({kind:'occurrence', row:r}, $event)" />
            </div>
          </article>
        </section>
        <section class="wt-card mb-4 p-4" aria-label="Flexible category totals">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <h2 class="text-lg m-0">Flexible category totals</h2>
            <Button text icon="pi pi-plus" label="Add category total" data-review-opener="category" @click="open({kind:'category'}, $event)" />
          </div>
          <p v-if="!report.categories.length" class="review-note">Enter a monthly category total or record individual items.</p>
          <article v-for="c in report.categories" :key="c.category" class="review-line">
            <div class="review-break"><strong>{{ c.category }}</strong>
              <div class="review-note">{{ c.mode === 'total' ? (c.approximate ? 'Approximate monthly total' : 'Entered monthly total') : c.complete ? 'Itemized review complete' : 'Itemized review open' }} · {{ c.detail_ids.length }} details</div>
            </div>
            <div class="review-values">
              <small v-if="c.mode === 'total'">Whole-category total <ObservedAmount :cents="c.total_cents" /> · Net itemized <ObservedAmount :cents="c.itemized_cents" /></small>
              <small v-if="c.mode === 'total' && c.total_cents !== null && c.itemized_cents !== null && c.total_cents < c.itemized_cents" class="review-error">Recorded details exceed the entered total by {{ budgetMoney(c.itemized_cents - c.total_cents) }}.</small>
              <span>Plan {{ budgetMoney(c.planned_cents) }}</span><strong>Actual <ObservedAmount :cents="c.actual_cents" /></strong><small v-if="c.actual_cents !== null">Variance <ObservedAmount :cents="c.variance_cents" /></small></div>
            <div class="flex flex-wrap gap-1">
              <Button v-if="c.mode === 'items'" :label="c.complete ? 'Reopen review' : 'Finish itemized review'" severity="secondary" outlined
                :aria-label="`${c.complete ? 'Reopen review' : 'Finish itemized review'} for ${c.category}`" :data-review-opener="'complete:'+c.category"
                @click="open({kind:'category', category:c, intent:c.complete ? 'reopen' : 'finish'}, $event)" />
              <Button text label="Edit total" :aria-label="`Edit total for ${c.category}`" :data-review-opener="'category:'+c.category" @click="open({kind:'category', category:c}, $event)" />
            </div>
          </article>
        </section>
        <section class="wt-card mb-4 p-4" aria-label="Recorded cash">
          <h2 class="text-lg m-0">Recorded cash</h2>
          <p v-if="!report.actuals.length" class="review-note">No itemized cash recorded for this booking month.</p>
          <article v-for="a in report.actuals" :key="a.id" class="review-line">
            <div class="review-break"><strong>{{ a.label }}</strong><div class="review-note">{{ formatDay(a.date) }} · {{ a.category }} · {{ budgetGroups[a.bucket] }}</div></div>
            <div class="review-values"><strong>{{ budgetMoney(a.amount_cents) }}</strong><small>{{ a.refund_of ? 'Linked refund' : a.source_id ? 'Statement' : 'Manual' }}<span v-if="a.bucket === 'flexible' && totalCategories.has(a.category)"> · Detail under total</span></small></div>
            <Button v-if="!a.occurrence_id && a.manual_id && !a.refund_of" text label="Edit item" :aria-label="`Edit item: ${a.label}`" :data-review-opener="a.id" @click="open({kind:'item', item:a}, $event)" />
          </article>
        </section>
        <section class="wt-card p-4 mb-4" aria-label="Statement bookings">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <h2 class="text-lg m-0">Statement bookings</h2>
            <label v-if="report.sources.length" class="wt-fields review-field">Show bookings <select v-model="filter" @change="slice = 0"><option value="all">All bookings</option><option value="unreviewed">Unresolved only</option></select></label>
          </div>
          <p v-if="!sources.length" class="review-note">No {{ filter === 'all' ? 'statement' : 'unresolved' }} bookings for this month.</p>
          <article v-for="s in sources.slice(slice*25, (slice+1)*25)" :key="s.id" class="review-line" :data-source-id="s.id">
            <div class="review-break"><strong>{{ s.label }}</strong><div class="review-note">{{ s.date ? formatDay(s.date) : 'Undated' }} · {{ providerNames[s.provider] }} · {{ s.account_id }} · {{ s.owner_id }}</div>
              <div v-for="match in s.matches" :key="match.occurrence_id" class="text-sm">
                <Button v-if="plannedById.has(match.occurrence_id)" text :label="`View match · ${match.label}`" :data-review-opener="s.id+match.occurrence_id"
                  @click="open({kind:'occurrence', row:plannedById.get(match.occurrence_id)!}, $event)" />
                <Button v-else-if="match.plan_month !== month" text :label="`${match.label} · ${monthName(match.plan_month)}`" @click="selectMonth(match.plan_month)" />
                <small v-else>Linked to {{ match.label }} · {{ match.category }}</small>
              </div>
              <Button v-for="a in manualBySource.get(s.id)" :key="a.id" text :label="`View match · ${a.label}`" :data-review-opener="s.id+a.id"
                @click="open({kind:'item', item:a}, $event)" />
              <small v-if="s.issue" class="review-error">{{ s.issue }}</small></div>
            <div class="review-values"><strong>{{ sourceAmount(s) }}</strong><small>{{ decisionLabel(s.decision) }}</small></div>
            <Button text label="Review booking" :aria-label="`Review booking ${s.label}`" :data-review-opener="s.id" @click="open({kind:'source', source:s}, $event)" />
          </article>
          <div v-if="sources.length > 25" class="flex flex-wrap gap-2 items-center">
            <Button text label="Previous bookings" :disabled="!slice" @click="slice--" /><span>{{ slice + 1 }} / {{ Math.ceil(sources.length/25) }}</span><Button text label="Next bookings" :disabled="(slice+1)*25 >= sources.length" @click="slice++" />
          </div>
          <details v-if="report.coverage.accounts.length" class="mt-3 review-note">
            <summary class="cursor-pointer">Imported account coverage · Cash balance unknown</summary>
            <p v-for="a in report.coverage.accounts" :key="a.account_id">{{ a.account_id }} · {{ a.owner_id }} · {{ providerNames[a.provider] }} · {{ a.scope === 'partial' ? 'Partial activity' : 'Activity export' }}</p>
          </details>
        </section>
      </template>
      <StatementImport v-if="target === 'import'" :month="month" @applied="result => notice = result" @close="target = undefined" />
      <ReviewEditor v-else-if="report && target" :report="report" :target="target" @close="target = undefined" @reload="reload" />
  </PageShell>
</template>

<style scoped>
.review-line { display: grid; grid-template-columns: minmax(0,1.3fr) minmax(0,.8fr) minmax(8rem,.85fr); align-items: center; gap: .75rem; border-top: 1px solid var(--wt-surface-border); padding: .7rem 0; }
.review-values { display: grid; gap: .1rem; font-size: .85rem; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.review-line > button { justify-self: start; min-height: 44px; }
@media (max-width: 700px) {
  .review-line { grid-template-columns: minmax(0,1.2fr) minmax(0,1fr); }
  .review-line > :nth-child(3) { grid-column: 1/-1; }
}
</style>
