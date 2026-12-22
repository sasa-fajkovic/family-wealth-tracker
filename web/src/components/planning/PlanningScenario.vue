<script setup lang="ts">
import { tr } from '../../i18n'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import ChoiceField from '../ui/ChoiceField.vue'
import { computed, provide, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Button from 'primevue/button'
import { getPlanning, previewPlanning, savePlanning } from '../../api/planning'
import { ApiError } from '../../api/client'
import type { Owner, PlanState, ScenarioPlan, Simulation } from '../../types/planning'
import { shiftMonth } from '../../utils/budget'
import EuroField from './EuroField.vue'
import ScenarioResults from './ScenarioResults.vue'
import { SlidersHorizontal, ChevronDown } from '@lucide/vue'

const confirmDanger = useDangerConfirm()
const config = ref<PlanState>()
const draft = ref<ScenarioPlan>()
const result = ref<Simulation>()
const subject = ref('all')
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const conflict = ref(false)
const saved = ref('')
const calculated = ref('')
const dirty = computed(() => !!draft.value && saved.value !== JSON.stringify(draft.value))
const stale = computed(() => !!result.value && calculated.value !== JSON.stringify([subject.value, draft.value]))
const owner = (): Owner | undefined => subject.value === 'all' ? undefined : subject.value === 'pool' ? null : subject.value.slice(2)
const ownerName = (id: Owner) => config.value?.persons.find(p => p.id === id)?.name ?? tr('householdPool')
const rentOptions = computed(() => config.value?.sources.filter(source => source.income_rule) ?? [])
const missingRent = computed(() => draft.value?.property.rent_rule_id && !rentOptions.value.some(s => s.key === 'rule:' + draft.value?.property.rent_rule_id))
function failed(e: unknown) {
  error.value = e instanceof Error ? e.message : tr('unableToLoadTheScenario')
  conflict.value = e instanceof ApiError && e.status === 409
}
async function calculate() {
  if (!draft.value) return
  const body: ScenarioPlan = JSON.parse(JSON.stringify(draft.value))
  const key = JSON.stringify([subject.value, body])
  const simulation = await previewPlanning(body, owner())
  result.value = simulation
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
async function run(save = false, finish = true) {
  if (busy.value || !draft.value || !config.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try {
    await calculate()
    if (save) {
      const updated = await savePlanning(draft.value, config.value.revision)
      config.value.revision = updated.revision
      saved.value = JSON.stringify(draft.value)
      notice.value = tr('scenarioSaved')
    }
    if (finish) editing.value = false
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
async function removeTransfer(id: string) {
  const transfer = draft.value?.transfers.find(item => item.id === id)
  if (!transfer || !draft.value) return
  const route = tr('transferRoute', { source: ownerName(transfer.from_owner), target: ownerName(transfer.to_owner) })
  if (!await confirmDanger({
    title: tr('removeThisTransfer'),
    review: tr('removeTransferFromScenario', { route, month: transfer.month }),
    message: tr('savingTheScenarioWillRemoveThisPlannedTransfer'),
    action: tr('confirmRemoval'),
  })) return
  draft.value.transfers = draft.value.transfers.filter(item => item.id !== id)
}
function confirmDiscard() { return !dirty.value || window.confirm(tr('discardUnsavedScenarioChanges')) }
function dateValue(e: Event) { return (e.target as HTMLInputElement).value || null }
onBeforeRouteLeave(() => confirmDiscard())
defineExpose({ confirmDiscard })
onMounted(load)

const people = computed(() => config.value?.persons.map(p => ({ value: p.id, label: p.name })) ?? [])
const owners = computed(() => [{ value: null, label: tr('householdPool') }, ...people.value])
const sourceOwners = computed(() => [
  { value: '', label: tr('householdPool') },
  { value: ':omit', label: tr('omitFromScenario') },
  ...people.value,
])
const viewOptions = computed(() => [
  { value: 'all', label: tr('wholeHousehold') },
  { value: 'pool', label: tr('householdPoolOnly') },
  ...people.value.map(p => ({ ...p, value: 'p:' + p.value })),
])
const rentSources = computed(() => [
  { value: null, label: tr('scenarioMonthlyAmount') },
  ...rentOptions.value.map(s => ({ value: s.key.slice(5), label: s.label })),
])

provide('choicesLocked', computed(() => busy.value))
</script>
<template>
  <section class="scenario wt-fields">
    <header class="scenario-header">
      <div><h2 class="text-lg font-semibold">{{ $t('planningScenario') }}</h2>
        <p class="mt-1 text-sm text-gray-600 dark:text-zinc-400">{{ $t('tryChangesToYourIncomeSpendingOrInvestments') }}</p></div>
      <ChoiceField v-if="config" class="plan-field" :label="$t('viewOwner')" v-model="subject"
        :options="viewOptions" @update:model-value="run(false, false)" />
      <button v-if="result" type="button" class="assumptions-toggle" :aria-expanded="editing" :disabled="busy" @click="editing = !editing">
        <SlidersHorizontal :size="17" />{{ editing ? $t('hideAssumptions') : $t('editAssumptions') }}<ChevronDown :size="17" />
      </button>
    </header>
    <p v-if="error" role="alert" class="mb-3 rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{{ error }}
      <Button v-if="conflict || !config" type="button" :label="$t('reloadSavedScenario')" text class="ml-2" @click="confirmDiscard() && load()" />
    </p>
    <p v-if="!draft && busy" role="status">{{ $t('loadingScenario') }}</p>
    <template v-if="draft && config">
      <div class="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.8fr)]">
        <form class="wt-card plan-card min-w-0" :class="{ folded: result && !editing }" @submit.prevent="run()">
          <fieldset :disabled="busy" class="space-y-4">
            <legend class="mb-3 font-semibold">{{ $t('assumptions') }}</legend>
            <div class="plan-grid">
              <label class="plan-field">{{ $t('openingMonth') }}<input v-model="draft.as_of" type="month" :max="config.current_month" required></label>
              <label class="plan-field">{{ $t('horizonInYears') }}<input v-model.number="draft.years" type="number" min="1" max="30" step="1" required></label>
            </div>
            <details open><summary>{{ $t('surplusAllocation') }}</summary>
              <div class="plan-grid mt-3">
                <label class="plan-field">{{ $t('cash') }}<input v-model.number="draft.cash_pct" type="number" min="0" max="100" step="0.01" required></label>
                <label class="plan-field">{{ $t('investments') }}<input v-model.number="draft.investment_pct" type="number" min="0" max="100" step="0.01" required></label>
                <label class="plan-field">{{ $t('investmentGrowthYear') }}<input v-model.number="draft.investment_growth_pct" type="number" min="-100" max="100" step="0.01" required></label>
              </div>
              <p class="hint">{{ $t('unallocated') }} {{ (100 - draft.cash_pct - draft.investment_pct).toLocaleString('de-DE') }}{{ $t('onlyTheSharesAssignedToCashOrInvestments') }}</p>
            </details>
            <details><summary>{{ $t('openingCashAccounts') }}</summary>
              <p class="hint">{{ $t('selectRecordedAssetsToTreatAsCashOther') }}</p>
              <label v-for="asset in config.cash_options" :key="asset.id" class="check"><input v-model="draft.cash_asset_ids" type="checkbox" :value="asset.id">{{ asset.label }} · {{ ownerName(asset.owner_id) }}</label>
              <p v-if="!config.cash_options.length" class="hint">{{ $t('noEligibleAssetAccounts') }}</p>
            </details>
            <details><summary>{{ $t('budgetAndOwnership') }}</summary>
              <label class="check"><input v-model="draft.include_budget" type="checkbox">{{ $t('includePlannedBudgetOccurrences') }}</label>
              <p class="hint">{{ $t('unassignedItemsBelongToTheHouseholdPoolEach') }}</p>
              <ChoiceField v-for="source in config.sources" :key="source.key" class="plan-field mt-2"
                :label="source.label + ' ownership'" :options="sourceOwners"
                :model-value="draft.excluded_budget_sources.includes(source.key) ? ':omit' : draft.budget_owners.find(o => o.source === source.key)?.owner_id ?? ''"
                @update:model-value="setBudgetOwner(source.key, $event)" />
            </details>
            <details><summary>{{ $t('propertyLoanAndRent') }}</summary>
              <label class="check"><input v-model="draft.property.enabled" type="checkbox">{{ $t('includePropertyScenario') }}</label>
              <ChoiceField class="plan-field" :label="$t('propertyOwner')" v-model="draft.property.owner_id"
                :options="owners" />
              <div class="plan-grid mt-3">
                <label class="plan-field">{{ $t('depositMonth') }}<input type="month" :value="draft.property.deposit_month" @input="draft.property.deposit_month = dateValue($event)"></label>
                <EuroField id="buy-deposit" v-model="draft.property.deposit_cents" :label="$t('purchaseDeposit')" />
                <label class="plan-field">{{ $t('closingMonth') }}<input type="month" :value="draft.property.closing_month" @input="draft.property.closing_month = dateValue($event)"></label>
                <EuroField id="buy-price" v-model="draft.property.price_cents" :label="$t('totalPurchasePrice')" />
                <EuroField id="buy-value" v-model="draft.property.value_cents" :label="$t('acquisitionValue')" />
                <label class="plan-field">{{ $t('propertyGrowthYear') }}<input v-model.number="draft.property.annual_growth_pct" type="number" min="-100" max="100" step="0.01"></label>
                <label class="plan-field">{{ $t('loanDrawMonth') }}<input type="month" :value="draft.property.loan_month" @input="draft.property.loan_month = dateValue($event)"></label>
                <EuroField id="loan-draw" v-model="draft.property.loan_cents" :label="$t('loanDisbursement')" />
                <label class="plan-field">{{ $t('loanInterestYear') }}<input v-model.number="draft.property.loan_interest_pct" type="number" min="0" max="100" step="0.01"></label>
                <EuroField id="loan-principal" v-model="draft.property.monthly_principal_cents" :label="$t('monthlyPrincipal')" />
                <label class="plan-field">{{ $t('firstRentMonth') }}<input type="month" :value="draft.property.rent_month" @input="draft.property.rent_month = dateValue($event)"></label>
                <EuroField v-if="!draft.property.rent_rule_id" id="rental-income" v-model="draft.property.monthly_rent_cents" :label="$t('monthlyRent')" />
              </div>
              <ChoiceField class="plan-field mt-3" :label="$t('rentSource')" v-model="draft.property.rent_rule_id"
                :options="rentSources" :placeholder="missingRent ? $t('unavailableLinkedIncomeRule') : undefined" />
              <p class="hint">{{ $t('aLinkedIncomeRuleRunsOnlyWhileThis') }}</p>
            </details>
            <details><summary>{{ $t('contingentVSOP') }}</summary>
              <label class="check"><input v-model="draft.vsop.enabled" type="checkbox">{{ $t('includeHypotheticalPayout') }}</label>
              <div class="plan-grid">
                <label class="plan-field">{{ $t('payoutMonth') }}<input type="month" :value="draft.vsop.month" @input="draft.vsop.month = dateValue($event)"></label>
                <EuroField id="vsop-cash" v-model="draft.vsop.payout_cents" :label="$t('assumedNetPayout')" />
                <ChoiceField class="plan-field" :label="$t('recipient')" v-model="draft.vsop.owner_id"
                  :options="owners" />
              </div><p class="hint">{{ $t('enterAHypotheticalCashAmountAfterTaxPayout') }}</p>
            </details>
            <details><summary>{{ $t('ownerTransfers') }}</summary>
              <div v-for="t in draft.transfers" :key="t.id" class="mt-3 space-y-2 border-b pb-3 dark:border-zinc-700">
                <div class="plan-grid">
                  <ChoiceField class="plan-field" :label="$t('fromOwner')" v-model="t.from_owner"
                    :options="owners" />
                  <ChoiceField class="plan-field" :label="$t('toOwner')" v-model="t.to_owner"
                    :options="owners" />
                  <label class="plan-field">{{ $t('transferMonth') }}<input v-model="t.month" type="month" required></label>
                  <EuroField :id="'transfer-' + t.id" v-model="t.amount_cents" :label="$t('transferAmount')" />
                  <ChoiceField class="plan-field" :label="$t('destination')" v-model="t.destination"
                    :options="[{ value: 'cash', label: $t('cashLabel') }, { value: 'investments', label: $t('brokerageInvestments') }]" />
                </div>
                <Button type="button" :label="$t('removeTransfer')" severity="danger" size="small" text @click="removeTransfer(t.id)" />
              </div>
              <Button type="button" :label="$t('addTransfer')" icon="pi pi-plus" severity="secondary" size="small" outlined class="mt-3" @click="addTransfer" />
            </details>
          </fieldset>
          <div class="plan-actions" :class="{ changed: dirty, message: notice }">
            <Button class="preview" type="submit" :label="$t('preview')" severity="secondary" outlined :disabled="busy" />
            <Button class="save" type="button" :label="$t('saveScenario')" :disabled="busy || !dirty || conflict" @click="run(true)" />
            <p v-if="notice || dirty" role="status">{{ dirty ? $t('unsavedAssumptions') : notice }}</p>
          </div>
        </form>
        <ScenarioResults v-if="result" :result="result" :people="config.persons" :stale="stale" />
      </div>
    </template>
  </section>
</template>
<style scoped>
.scenario { color: var(--wt-text); margin-block: 1rem; }
.scenario-header { display: flex; align-items: flex-end; justify-content: space-between; gap: .75rem; flex-wrap: wrap; margin-bottom: 1rem; }
.assumptions-toggle { display: none; }
.plan-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; margin-top: 1rem; }
.plan-actions p { font-size: .82rem; color: var(--wt-text-muted); }
@media (max-width: 1023px) {
  form.folded { display: contents; }
  .folded fieldset, .folded .preview, .folded .plan-actions:not(.changed) .save, .folded .plan-actions:not(.changed,.message) { display: none; }
  .folded .plan-actions { justify-content: space-between; margin: 0; }
  .folded .plan-actions p { order: -1; }
  .scenario-header { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .5rem; margin-bottom: .8rem; }
  .scenario-header > div:first-child { grid-column: 1/-1; }
  .scenario-header > div:first-child p { display: none; }
  .assumptions-toggle { display: flex; min-height: 2.75rem; gap: .55rem; align-items: center; padding: .65rem .85rem; border: 1px solid var(--wt-surface-border); background: var(--wt-surface); color: var(--wt-action); border-radius: .75rem; font-size: .9rem; font-weight: 600; }
  .assumptions-toggle svg:last-child { margin-left: auto; }
  .assumptions-toggle[aria-expanded=true] svg:last-child { transform: rotate(180deg); }
}
@media (max-width: 540px) {
  .scenario-header > div:first-child { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .scenario-header :deep(.p-select-label) { font-size: .82rem; padding-inline: .55rem 0; align-self: center; }
  .scenario-header :deep(.p-select) { min-height: 2.75rem; align-items: center; }
  .assumptions-toggle { font-size: .82rem; padding: .5rem .65rem; }
  .assumptions-toggle svg:last-child { display: none; }
}
@media (max-width: 360px) {
  .assumptions-toggle svg:first-child { display: none; }
  .assumptions-toggle { max-width: 7rem; }
}
.plan-card { padding: 1rem; }
.hint { @apply mt-2 text-xs leading-relaxed; color: var(--wt-text-muted); }
.plan-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); gap: .75rem; }
.plan-grid :is(.wt-choice, :has(> input[type=month])) { grid-column: 1/-1; }
.scenario :deep(.p-select-label) { white-space: normal; overflow-wrap: anywhere; }
.scenario :deep(.plan-field input) { min-width: 0; width: 100%; }
.scenario :deep(.wt-choice) { max-width: 100%; }
.scenario :deep(.plan-field) { @apply flex min-w-0 flex-col gap-1 text-xs font-medium text-gray-600 dark:text-zinc-300; }
.scenario details summary { @apply cursor-pointer text-sm font-semibold; }
form details { @apply border-t border-gray-200 pt-3 dark:border-zinc-700; }
.check { @apply my-2 flex items-center gap-2 text-sm; }
</style>
