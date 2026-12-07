<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Button from 'primevue/button'
import { getPlanning, previewPlanning, savePlanning } from '../../api/planning'
import { ApiError } from '../../api/client'
import type { Balances, Owner, PlanState, ScenarioPlan, Simulation } from '../../types/planning'
import { eurFmt } from '../../utils/formatters'
import { shiftMonth } from '../../utils/budget'
import EuroField from './EuroField.vue'
import ScenarioChart from './ScenarioChart.vue'

const config = ref<PlanState>()
const draft = ref<ScenarioPlan>()
const result = ref<Simulation>()
const subject = ref('all')
const index = ref(0)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const conflict = ref(false)
const saved = ref('')
const calculated = ref('')
const dirty = computed(() => !!draft.value && saved.value !== JSON.stringify(draft.value))
const stale = computed(() => !!result.value && calculated.value !== JSON.stringify([subject.value, draft.value]))
const owner = (): Owner | undefined => subject.value === 'all' ? undefined : subject.value === 'pool' ? null : subject.value.slice(2)
const ownerName = (id: Owner) => config.value?.persons.find(p => p.id === id)?.name ?? 'Household pool'
const fmt = (c: number) => eurFmt.format(c / 100)
const selected = computed(() => result.value?.months[index.value])
const last = computed(() => result.value && result.value.months[result.value.months.length - 1])
const rentOptions = computed(() => config.value?.sources.filter(source => source.income_rule) ?? [])
const missingRent = computed(() => draft.value?.property.rent_rule_id && !rentOptions.value.some(s => s.key === 'rule:' + draft.value?.property.rent_rule_id))
const moneyRows: [keyof Balances, string][] = [
  ['cash_cents', 'Cash'], ['investments_cents', 'Scenario investments'],
  ['recorded_assets_cents', 'Other opening assets'], ['recorded_debt_cents', 'Opening liabilities'],
  ['property_cents', 'Scenario property'], ['deposit_cents', 'Purchase deposit'], ['loan_cents', 'Scenario loan'],
]
function failed(e: unknown) {
  error.value = e instanceof Error ? e.message : 'Unable to load the scenario.'
  conflict.value = e instanceof ApiError && e.status === 409
}
async function calculate() {
  if (!draft.value) return
  const body: ScenarioPlan = JSON.parse(JSON.stringify(draft.value))
  const key = JSON.stringify([subject.value, body])
  const simulation = await previewPlanning(body, owner())
  result.value = simulation
  index.value = Math.min(index.value, simulation.months.length - 1)
  calculated.value = key
}
async function load() {
  busy.value = true; error.value = ''; notice.value = ''
  try {
    config.value = await getPlanning()
    saved.value = JSON.stringify(config.value.plan)
    draft.value = JSON.parse(saved.value)
    conflict.value = false
    await calculate()
  } catch (e) { failed(e) } finally { busy.value = false }
}
async function run(save = false) {
  if (busy.value || !draft.value || !config.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try {
    await calculate()
    if (save) {
      const updated = await savePlanning(draft.value, config.value.revision)
      config.value.revision = updated.revision
      saved.value = JSON.stringify(draft.value)
      notice.value = 'Scenario saved.'
    }
  } catch (e) { failed(e) } finally { busy.value = false }
}
function setBudgetOwner(key: string, value: string) {
  if (!draft.value) return
  const list = draft.value.budget_owners.filter(o => o.source !== key)
  draft.value.excluded_budget_sources = draft.value.excluded_budget_sources.filter(s => s !== key)
  if (value === ':omit') draft.value.excluded_budget_sources.push(key)
  else if (value) list.push({ source: key, owner_id: value })
  draft.value.budget_owners = list
}
function addTransfer() {
  const p = draft.value
  if (!p) return
  p.transfers.push({ id: Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join(''),
    month: shiftMonth(p.as_of, 1), from_owner: null, to_owner: config.value?.persons[0]?.id ?? null, amount_cents: 0, destination: 'investments' })
}
function confirmDiscard() { return !dirty.value || window.confirm('Discard unsaved scenario changes?') }
function dateValue(e: Event) { return (e.target as HTMLInputElement).value || null }
onBeforeRouteLeave(() => confirmDiscard())
defineExpose({ confirmDiscard })
onMounted(load)
</script>
<template>
  <section class="scenario py-5">
    <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 class="text-2xl font-semibold tracking-tight">Planning scenario</h1>
        <p class="mt-1 text-sm text-gray-600 dark:text-zinc-400">Model future cash flows and ownership from a recorded opening balance.</p></div>
      <label v-if="config" class="plan-field">View owner
        <select aria-label="View owner" v-model="subject" :disabled="busy" @change="run()"><option value="all">Whole household</option><option value="pool">Household pool only</option><option v-for="person in config.persons" :key="person.id" :value="'p:' + person.id">{{ person.name }}</option></select>
      </label>
    </header>
    <p v-if="error" role="alert" class="mb-3 rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{{ error }}
      <button v-if="conflict || !config" type="button" class="ml-2 underline" @click="confirmDiscard() && load()">Reload saved scenario</button>
    </p>
    <p v-if="!draft && busy" role="status">Loading scenario…</p>
    <template v-if="draft && config">
      <div class="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.8fr)]">
        <form class="wt-card plan-card min-w-0" @submit.prevent="run()">
          <fieldset :disabled="busy" class="space-y-4">
            <legend class="mb-3 font-semibold">Assumptions</legend>
            <div class="plan-grid">
              <label class="plan-field">Opening month<input v-model="draft.as_of" type="month" :max="config.current_month" required></label>
              <label class="plan-field">Horizon in years<input v-model.number="draft.years" type="number" min="1" max="30" step="1" required></label>
            </div>
            <details open><summary>Surplus allocation</summary>
              <div class="plan-grid mt-3">
                <label class="plan-field">Cash %<input v-model.number="draft.cash_pct" type="number" min="0" max="100" step="0.01" required></label>
                <label class="plan-field">Investments %<input v-model.number="draft.investment_pct" type="number" min="0" max="100" step="0.01" required></label>
                <label class="plan-field">Investment growth % / year<input v-model.number="draft.investment_growth_pct" type="number" min="-100" max="100" step="0.01" required></label>
              </div>
              <p class="hint">Unallocated {{ (100 - draft.cash_pct - draft.investment_pct).toLocaleString() }}%. Only the shares assigned to cash or investments increase projected wealth. A deficit reduces cash. New investments begin growing next month.</p>
            </details>
            <details><summary>Opening cash accounts</summary>
              <p class="hint">Select recorded assets to treat as cash. Other included balances retain their tracking assignment and applicable growth rate.</p>
              <label v-for="asset in config.cash_options" :key="asset.id" class="check"><input v-model="draft.cash_asset_ids" type="checkbox" :value="asset.id">{{ asset.label }} · {{ ownerName(asset.owner_id) }}</label>
              <p v-if="!config.cash_options.length" class="hint">No eligible asset accounts.</p>
            </details>
            <details><summary>Budget and ownership</summary>
              <label class="check"><input v-model="draft.include_budget" type="checkbox">Include planned budget occurrences</label>
              <p class="hint">Unassigned items belong to the household pool. Each owner keeps their own surplus. Omit a budget payment already modeled as a loan payment or transfer.</p>
              <label v-for="source in config.sources" :key="source.key" class="plan-field mt-2">{{ source.label }}
                <select :aria-label="source.label + ' ownership'" :value="draft.excluded_budget_sources.includes(source.key) ? ':omit' : draft.budget_owners.find(o => o.source === source.key)?.owner_id ?? ''" @change="setBudgetOwner(source.key, ($event.target as HTMLSelectElement).value)">
                  <option value="">Household pool</option><option value=":omit">Omit from scenario</option><option v-for="person in config.persons" :key="person.id" :value="person.id">{{ person.name }}</option>
                </select>
              </label>
            </details>
            <details><summary>Property, loan and rent</summary>
              <label class="check"><input v-model="draft.property.enabled" type="checkbox">Include property scenario</label>
              <label class="plan-field">Property owner<select aria-label="Property owner" v-model="draft.property.owner_id"><option :value="null">Household pool</option><option v-for="person in config.persons" :key="person.id" :value="person.id">{{ person.name }}</option></select></label>
              <div class="plan-grid mt-3">
                <label class="plan-field">Deposit month<input type="month" :value="draft.property.deposit_month" @input="draft.property.deposit_month = dateValue($event)"></label>
                <EuroField id="buy-deposit" v-model="draft.property.deposit_cents" label="Purchase deposit" />
                <label class="plan-field">Closing month<input type="month" :value="draft.property.closing_month" @input="draft.property.closing_month = dateValue($event)"></label>
                <EuroField id="buy-price" v-model="draft.property.price_cents" label="Total purchase price" />
                <EuroField id="buy-value" v-model="draft.property.value_cents" label="Acquisition value" />
                <label class="plan-field">Property growth % / year<input v-model.number="draft.property.annual_growth_pct" type="number" min="-100" max="100" step="0.01"></label>
                <label class="plan-field">Loan draw month<input type="month" :value="draft.property.loan_month" @input="draft.property.loan_month = dateValue($event)"></label>
                <EuroField id="loan-draw" v-model="draft.property.loan_cents" label="Loan disbursement" />
                <label class="plan-field">Loan interest % / year<input v-model.number="draft.property.loan_interest_pct" type="number" min="0" max="100" step="0.01"></label>
                <EuroField id="loan-principal" v-model="draft.property.monthly_principal_cents" label="Monthly principal" />
                <label class="plan-field">First rent month<input type="month" :value="draft.property.rent_month" @input="draft.property.rent_month = dateValue($event)"></label>
                <EuroField v-if="!draft.property.rent_rule_id" id="rental-income" v-model="draft.property.monthly_rent_cents" label="Monthly rent" />
              </div>
              <label class="plan-field mt-3">Rent source<select aria-label="Rent source" v-model="draft.property.rent_rule_id"><option :value="null">Scenario monthly amount</option><option v-if="missingRent" :value="draft.property.rent_rule_id" disabled>Unavailable linked income rule</option><option v-for="s in rentOptions" :key="s.key" :value="s.key.slice(5)">{{ s.label }}</option></select></label>
              <p class="hint">A linked income rule runs only while this property scenario is enabled and from its first rent month. Keep dates blank to omit individual events.</p>
            </details>
            <details><summary>Contingent VSOP</summary>
              <label class="check"><input v-model="draft.vsop.enabled" type="checkbox">Include hypothetical payout</label>
              <div class="plan-grid">
                <label class="plan-field">Payout month<input type="month" :value="draft.vsop.month" @input="draft.vsop.month = dateValue($event)"></label>
                <EuroField id="vsop-cash" v-model="draft.vsop.payout_cents" label="Assumed net payout" />
                <label class="plan-field">Recipient<select aria-label="Recipient" v-model="draft.vsop.owner_id"><option :value="null">Household pool</option><option v-for="person in config.persons" :key="person.id" :value="person.id">{{ person.name }}</option></select></label>
              </div><p class="hint">Enter a hypothetical cash amount after tax. Payout is disabled by default.</p>
            </details>
            <details><summary>Owner transfers</summary>
              <div v-for="(t,i) in draft.transfers" :key="t.id" class="mt-3 space-y-2 border-b pb-3 dark:border-zinc-700">
                <div class="plan-grid">
                  <label class="plan-field">From owner<select aria-label="From owner" v-model="t.from_owner"><option :value="null">Household pool</option><option v-for="person in config.persons" :key="person.id" :value="person.id">{{ person.name }}</option></select></label>
                  <label class="plan-field">To owner<select aria-label="To owner" v-model="t.to_owner"><option :value="null">Household pool</option><option v-for="person in config.persons" :key="person.id" :value="person.id">{{ person.name }}</option></select></label>
                  <label class="plan-field">Transfer month<input v-model="t.month" type="month" required></label>
                  <EuroField :id="'transfer-' + t.id" v-model="t.amount_cents" label="Transfer amount" />
                  <label class="plan-field">Destination<select aria-label="Destination" v-model="t.destination"><option value="cash">Cash</option><option value="investments">Brokerage investments</option></select></label>
                </div>
                <Button type="button" label="Remove transfer" severity="secondary" size="small" text @click="draft.transfers.splice(i,1)" />
              </div>
              <Button type="button" label="Add transfer" severity="secondary" size="small" outlined class="mt-3" @click="addTransfer" />
            </details>
            <div class="flex flex-wrap gap-2"><Button type="submit" label="Preview" severity="secondary" outlined /><Button type="button" label="Save scenario" :disabled="!dirty || conflict" @click="run(true)" /></div>
          </fieldset>
          <p v-if="notice || dirty" role="status" class="hint">{{ dirty ? 'Unsaved assumptions' : notice }}</p>
        </form>
        <section v-if="result && selected && last" class="min-w-0 space-y-4" aria-label="Scenario results">
          <p v-if="stale" class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">Showing the last preview. Preview your changes to update the figures.</p>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div class="wt-card plan-card"><span class="caption">Recorded opening · {{ result.as_of }}</span><strong>{{ result.recorded.some(r => r.amount_cents !== null) ? fmt(result.opening.net_worth_cents) : 'No recorded balance' }}</strong></div>
            <div class="wt-card plan-card"><span class="caption">Scenario net worth · {{ last.month }}</span><strong>{{ fmt(last.net_worth_cents) }}</strong></div>
            <div class="wt-card plan-card"><span class="caption">Scenario cash · {{ last.month }}</span><strong :class="last.cash_cents < 0 && 'text-red-600 dark:text-red-400'">{{ fmt(last.cash_cents) }}</strong></div>
          </div>
          <div class="wt-card plan-card"><h2 class="mb-3 font-semibold">Projected balances</h2><ScenarioChart :result="result" /></div>
          <div class="wt-card plan-card">
            <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="font-semibold">Monthly balance sheet</h2>
              <label class="plan-field">Scenario month<select aria-label="Scenario month" v-model.number="index"><option v-for="(m,i) in result.months" :key="m.month" :value="i">{{ m.month }}</option></select></label>
            </div>
            <dl class="mt-3 grid gap-x-6 sm:grid-cols-2"><div v-for="[key,label] in moneyRows" :key="key" class="flex justify-between gap-2 border-b py-2 text-sm dark:border-zinc-800"><dt>{{ label }}</dt><dd class="tabular-nums">{{ fmt(selected[key]) }}</dd></div></dl>
            <div class="mt-3 flex justify-between font-semibold"><span>Net worth</span><span>{{ fmt(selected.net_worth_cents) }}</span></div>
            <p class="hint">Remaining expected surplus through {{ selected.month }} · {{ fmt(selected.unallocated_cents) }} outside net worth.</p>
            <p v-if="selected.funding_gap_cents > 0" class="hint text-red-700 dark:text-red-300">Owner-level cash shortfalls total {{ fmt(selected.funding_gap_cents) }} this month.</p>
            <details class="mt-4"><summary>Expected movements · {{ selected.month }}</summary><ul class="mt-2 text-sm"><li v-for="(e,i) in selected.events" :key="i" class="flex justify-between gap-2 py-1"><span>{{ e.label }} · {{ ownerName(e.owner_id) }}</span><span class="shrink-0 tabular-nums">{{ fmt(e.amount_cents) }}</span></li></ul><p v-if="!selected.events.length" class="hint">No scheduled cash movements.</p></details>
          </div>
          <details class="wt-card plan-card"><summary>Opening balances and calculation</summary>
            <p class="hint">Opening uses the latest recorded balance on or before {{ result.as_of }} for each included asset. Earlier balances carry forward under their stored owner assignment. {{ result.missing_opening }} missing balances contribute no opening value. This scenario omits {{ result.ignored_future_points }} later-dated legacy data points. Asset projections continue to use their existing anchors.</p>
            <ul class="mt-2 text-sm"><li v-for="r in result.recorded" :key="r.id" class="flex flex-wrap justify-between gap-x-2 py-1"><span>{{ r.label }} · {{ ownerName(r.owner_id) }} · {{ r.observation_month ?? 'missing' }}</span><span>{{ r.amount_cents === null ? '—' : fmt(r.amount_cents) }}</span></li></ul>
            <p class="hint">Recorded noncash assets grow at their configured annual rates when included in projections. Opening liabilities stay flat. Cash earns zero. Net worth sums the asset and liability balances above. Growth applies to the opening monthly balance. Loan interest uses the outstanding balance × annual rate ÷ 12. Principal repayments exchange cash for reduced debt. Assumptions never become observations automatically.</p>
          </details>
        </section>
      </div>
    </template>
  </section>
</template>
<style scoped>
.scenario { @apply text-gray-900 dark:text-zinc-100; }
.plan-card { padding: 1rem; }
.plan-card strong { @apply mt-1 block break-words text-xl font-semibold tracking-tight tabular-nums; }
.caption, .hint { @apply text-xs leading-relaxed text-gray-600 dark:text-zinc-400; }
.hint { @apply mt-2; }
.plan-grid { @apply grid grid-cols-1 gap-3 min-[400px]:grid-cols-2; }
.scenario :deep(.plan-field) { @apply flex min-w-0 flex-col gap-1 text-xs font-medium text-gray-600 dark:text-zinc-300; }
.scenario :deep(.plan-field input), .plan-field select { @apply min-h-10 w-full min-w-0 px-2 py-1.5 text-sm; border: 1px solid var(--wt-field-border); border-radius: var(--wt-radius); background: var(--wt-surface); color: var(--wt-text); }
.scenario details summary { @apply cursor-pointer text-sm font-semibold; }
form details { @apply border-t border-gray-200 pt-3 dark:border-zinc-700; }
.check { @apply my-2 flex items-center gap-2 text-sm; }
</style>
