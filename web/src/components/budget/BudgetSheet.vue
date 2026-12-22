<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import { ArrowLeft, LayoutGrid, SquarePen, Search, X } from '@lucide/vue'
import { distinctColors, planColor } from '../../design/planColors'
import Glyph from '../../design/Glyph.vue'
import StartBudget from './StartBudget.vue'
import PlanOrigin from './PlanOrigin.vue'
import BudgetFlow from '../../design/BudgetFlow.vue'
import PlanIcon from '../../design/PlanIcon.vue'
import { usePlanView, type PlanView } from '../../design/plan'
import CategoryEditor from './CategoryEditor.vue'
import RemoveItem from './RemoveItem.vue'
import type { CategoryAction } from '../../utils/budgetCategories'
import PocketEditor from './PocketEditor.vue'
import RecurringRules from './RecurringRules.vue'
import QuickAmounts from './QuickAmounts.vue'
import SheetAmount from './SheetAmount.vue'
import BudgetCards from '../../design/family/BudgetCards.vue'
import { useBudgetSheet } from '../../composables/useBudgetSheet'
import type { BudgetMonth, BudgetOccurrence, BudgetSection, BudgetState, BudgetTarget, MonthlyPocket } from '../../types/budget'
import { activeRevision, budgetMoney, monthName, ruleInEffect } from '../../utils/budget'

const props = defineProps<{ state: BudgetState; data: BudgetMonth; switching: boolean; copyFrom?: string }>()
const expansion = defineModel<Record<string, boolean>>('expansion', { required: true })
const emit = defineEmits<{ open: [target: BudgetTarget, event: Event | HTMLElement]; copy: [from: string]; reload: []; addingCategory: [name: string] }>()
const { month } = props.data
const quick = defineModel<boolean>('quick', { required: true })
const hasEntries = !!(props.data.occurrences.length || props.data.pockets.length)
const canSwitch = hasEntries
const editingAmounts = computed(() => canSwitch && quick.value)
const sheet = useBudgetSheet(props.state, props.data, (row, event) => emit('open', { kind: 'occurrence', row, receive: true }, event))
const { values, changes, monthOnly, savedMonthOnly, changed, dirty, saving, problem, conflict, invalid, overflow, groups, income, sum, earned, spending, reserved, left, amount, setAmount, useOnce, save, discard } = sheet
const receipts = computed(() => {
  let recorded = 0
  let pending = 0
  let count = 0
  for (const { link } of sheet.rows) {
    if (link?.kind !== 'income') continue
    count++
    if (link.received_cents === null) pending += link.expected_cents
    else recorded += link.received_cents
  }
  return count ? { recorded, pending } : null
})
const view = defineModel<PlanView>('view', { required: true })
const display = usePlanView(view, income, groups, props.data)
const { focus, selected, detail, term, filters, choose, showSection, pockets, showPockets, noMatches, nextCell } = display
const wide = computed(() => (focus.value !== 'all' && !term.value || true))
const plan = ref<HTMLElement>()
const incomeColor = distinctColors(income.map(([label]) => label), 'income')
const pocketColor = distinctColors(props.data.pockets.map(p => p.name), 'pockets')
const groupColor = (name: string, tone: BudgetSection) => tone === 'income' && incomeColor ? incomeColor(name) : planColor(name, tone)
const flowIncome = computed(() => income.map(([label, rows]) => ({ label, value: sum(rows), color: incomeColor?.(label) })))
const flowPockets = computed(() => props.data.pockets.map(p => ({ id: p.id, label: p.name, value: amount(p.id), color: pocketColor?.(p.name) })))
async function jumpTo(target: 'income' | 'costs' | 'pockets' | 'all', key: string) {
  choose(target, target === 'income' || target === 'costs' ? key : '')
  await nextTick()
  const selector = target === 'pockets'
    ? key ? '[data-pocket="' + CSS.escape(key) + '"] input' : '.pockets .plan-item'
    : target === 'all' ? '.toolbar button' : '.panel.' + target + ' :is(.subtotal, [data-budget-category])'
  const item = Array.from(plan.value?.querySelectorAll<HTMLElement>(selector) ?? []).find(el => el.getClientRects().length)
    ?? plan.value?.querySelector<HTMLElement>('.panel.' + target + ' h2 button')
  if (item) {
    item.focus({ preventScroll: true })
    const toolbar = (target !== 'pockets' || !key) && plan.value?.querySelector('.toolbar')
    if (toolbar) toolbar.scrollIntoView({ block: 'start' })
    else item.scrollIntoView({ block: 'center' })
  }
}
const focusOptions = ['income', 'costs', 'pockets', 'all']
function selectTotal(i: number) {
  const section = focusOptions[i]
  choose(!term.value && focus.value === section && !detail.value ? 'all' : section)
}
const percentages = computed(() => metrics.value.slice(1).map(metric => Math.max(0,metric.cents) / Math.max(1,earned.value,spending.value+reserved.value) * 100))
function shortcuts(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== 's' || (!event.ctrlKey && !event.metaKey) || document.querySelector('[aria-modal="true"]')) return
  event.preventDefault()
  if (dirty.value) void save()
}
onMounted(() => window.addEventListener('keydown', shortcuts))
onUnmounted(() => window.removeEventListener('keydown', shortcuts))
function quickAdd(kind: string) {
  quick.value = false
  if (kind === 'pocket') {
    choose('pockets')
    editor.value = 'new'
  }
  if (kind === 'category' || kind === 'income-category') {
    categoryEditor.value = { kind: 'add', section: kind === 'income-category' ? 'income' : 'costs' }
  }
}
defineExpose({ dirty, saving, quickAdd, discard, jumpTo })
const skipped = props.state.budget.rules.filter(rule =>
  ruleInEffect(rule, month) && rule.exceptions.some(edit => edit.month === month && 'skip' in edit),
).map(rule => ({ id: rule.id, label: activeRevision(rule, month)?.label }))

const editor = shallowRef<MonthlyPocket | 'new'>()
const managingRules = ref(false)
const incomplete = computed(() => overflow.value || !!invalid.value.length)
const metrics = computed(() => [
  { label: tr('income'), cents: earned.value, tone: 'income', icon: 'money-bill' },
  { label: tr('expenses'), cents: spending.value, tone: 'costs', icon: 'receipt' },
  { label: tr('pockets'), cents: reserved.value, tone: 'pockets', icon: 'wallet' },
  { label: incomplete.value ? tr('checkAmounts') : left.value < 0 ? tr('overBudget') : left.value || !earned.value ? tr('toAllocate') : tr('fullyAllocated'),
    cents: left.value, tone: left.value < 0 || incomplete.value ? 'costs' : 'remainder', icon: left.value === 0 && earned.value ? 'check' : 'calculator' },
])
function share(cents: number) {
  return earned.value && !incomplete.value ? (cents * 100 / earned.value).toFixed(1) + '%' : '—'
}
const categoryEditor = ref<CategoryAction>()
const removing = shallowRef<BudgetOccurrence>()
const sections = [
  { title: tr('income'), tone: 'income', item: 'income', groups: income, open: true },
  { title: tr('expenses'), tone: 'costs', item: 'expense', groups, open: groups.reduce((count, [, rows]) => count + rows.length, 0) <= 10 },
] as const
type Section = typeof sections[number]
const expandable = (section: Section) => section.groups.filter(([, rows]) => rows.length > (1))
const showExpandAll = (section: Section) => !term.value && !detail.value && expandable(section).length > (1)
const isOpen = (section: Section, category: string) => {
  if (term.value || (detail.value && selected.value?.tone === section.tone && selected.value.name === category)) return true
  return expansion.value[section.tone + ':' + category] ?? false
}
const allOpen = (section: Section) => expandable(section).every(([category]) => isOpen(section, category))
function toggle(section: Section, category?: string) {
  if (term.value || detail.value) {
    if (category) {
      choose(section.tone)
      expansion.value[section.tone + ':' + category] = false
    }
    return
  }
  const next = { ...expansion.value }
  if (category) next[section.tone + ':' + category] = !isOpen(section, category)
  else {
    const open = !allOpen(section)
    for (const [name] of expandable(section)) next[section.tone + ':' + name] = open
  }
  expansion.value = next
}
function addItem(section: BudgetSection, event: Event, category?: string, rows?: BudgetOccurrence[]) {
  const bucket = section === 'income' ? 'income' : rows?.length && rows.every(r => r.bucket === 'flexible') ? 'flexible' : 'fixed'
  emit('open', { kind: 'new-rule', month, defaults: { bucket, category } }, event)
}
function closeDialog() {
  if (saving.value) return
  categoryEditor.value = undefined
  removing.value = undefined
  emit('addingCategory', '')
  reset()
}
function saveCategory(next: BudgetState, category: string) {
  if (categoryEditor.value && category) emit('addingCategory', categoryEditor.value.section + ':' + category)
  save(next)
}
function reset() {
  const reload = conflict.value
  discard()
  if (reload) emit('reload')
}
</script>

<template>
  <div ref="plan" class="sheet plan-cards" @keydown.capture="nextCell">
    <StartBudget v-if="!data.occurrences.length && !data.pockets.length" :month="month"
      :previous="copyFrom" :disabled="saving || dirty" @copy="emit('copy', $event)" />
    <section v-else :aria-label="$t('plannedTotals')" class="summary wt-card">
      <div v-for="(metric, i) of metrics" :key="i" :class="metric.tone">
        <button class="metric-open" :aria-label="i === 3 ? $t('showTheFullPlan') : $t('show') + ' ' + filters[i + 1].label"
          :aria-pressed="!term && focus === focusOptions[i]" @click="selectTotal(i)">
          <i v-if="i < 3" aria-hidden="true" :class="!term && focus === focusOptions[i] && !detail ? 'pi pi-times' : 'pi pi-arrow-up-right'" />
        </button>
        <span>
          <PlanIcon :index="i" :warning="i === 3 && metric.tone === 'costs'" />
          {{ metric.label }}
        </span>
        <strong :data-testid="i === 3 ? 'budget-remaining' : undefined">{{ incomplete ? '—' : budgetMoney(metric.cents) }}</strong>
      </div>
    </section>
    <div v-if="receipts && !incomplete" class="receipts">
      <span>{{ $t('householdIncome') }}</span>
      <span><b>{{ budgetMoney(receipts.recorded) }}</b> {{ $t('received') }}</span>
      <span v-if="receipts.pending"><b>{{ budgetMoney(receipts.pending) }}</b> {{ $t('stillExpected') }}</span>
    </div>
    <div v-if="canSwitch || data.origin || (!incomplete && (earned || spending || reserved))" class="plan-context">
      <div v-if="canSwitch" class="view-mode" role="group" :aria-label="$t('budgetLayout')">
        <button type="button" :aria-pressed="!quick" @click="quick = false"><LayoutGrid :size="15" aria-hidden="true" /> {{ $t('cards') }}</button>
        <button type="button" :aria-pressed="quick" @click="quick = true"><SquarePen :size="15" aria-hidden="true" /> {{ $t('quickEdit') }}</button>
      </div>
      <div v-if="(editingAmounts) && !incomplete && (earned || spending || reserved)" class="plan-allocation" aria-hidden="true">
        <i v-for="(pct,i) in percentages" :key="i" :style="{width:pct+'%',background:'var(--chart-'+['out','fund','rest'][i]+')'}" />
      </div>
      <PlanOrigin v-if="data.origin" :origin="data.origin" />
    </div>
    <BudgetFlow v-if="canSwitch && !editingAmounts"
      :income="flowIncome" :costs="spending" :pockets="flowPockets" :left="left" :disabled="saving || dirty" :incomplete="incomplete"
      @add="quickAdd('pocket')" @select="jumpTo" />
    <div v-if="!dirty || canSwitch" class="toolbar">
      <div class="plan-choices" role="group" :aria-label="$t('showBudgetItems')">
        <button v-for="filter in filters" :key="filter.value" :aria-pressed="!term && focus === filter.value" @click="choose(filter.value)">{{ filter.label }}</button>
      </div>
      <label class="plan-search">
        <Search aria-hidden="true" />
        <input v-model="view.query" type="search" :disabled="switching" :placeholder="$t('findItemOrCategory')" :aria-label="$t('findAnItemOrCategory')">
      </label>
      <Button v-if="state.budget.rules.length" class="plan-rules" :disabled="saving || dirty" :label="$t('manageRules')" icon="pi pi-list" severity="secondary" outlined @click="managingRules = true" />
    </div>
    <div v-if="dirty || problem || incomplete" class="toolbar" :class="{ editing: dirty }">
      <template v-if="dirty">
        <strong role="status" :class="{ danger: left < 0 }"><span v-if="canSwitch" class="edits">{{ $t('changesCount', changes.length) }} · </span>{{ monthName(month) }} · {{ incomplete ? $t('checkAmounts') : budgetMoney(left) + ' left' }}</strong>
        <Button :label="conflict ? $t('reloadBudget') : $t('discard')" severity="secondary" :disabled="saving" @click="reset" />
        <Button :label="$t('saveChanges')" icon="pi pi-check" :disabled="saving || incomplete || conflict" @click="save()" />
      </template>
      <p v-if="!editor && !categoryEditor && !removing && (problem || incomplete)" role="alert" class="danger w-full">
        {{ problem || (overflow ? $t('theTotalExceedsTheSupportedRange') : $t('enterANonnegativeAmountWithUpToTwoLabel')) }}
      </p>
    </div>

    <div v-if="(term || detail || focus !== 'all')" class="plan-filter">
      <button v-if="detail" class="plan-reset" @click="choose(focus)"><ArrowLeft />{{ $t('all') }} {{ focus }}</button>
      <button v-else class="plan-reset" @click="choose('all')">{{ term ? $t('clearSearch') : selected?.name || $t('showAllItems') }} <X /></button>
    </div>
    <p v-if="noMatches" role="status" class="empty wt-card">{{ $t('noItemsOrCategoriesMatchYourSearch') }}</p>
    <QuickAmounts v-if="editingAmounts" :switching="switching" :sheet="sheet" :display="display" :data="data" :incomplete="incomplete" />
    <div v-else>
    <div class="columns" :class="{ 'plan-wide': wide }">
      <section v-for="section in sections" v-show="showSection(section.tone,section.groups)" :key="section.tone" :class="['panel wt-card', section.tone]" :aria-label="section.title">
        <div class="section-heading">
          <h2>
            {{ section.title }}
            <button class="action add-category" :disabled="dirty || saving" :aria-label="section.tone === 'income' ? $t('addIncomeCategory') : $t('addCategoryLabel')"
              @click="categoryEditor = { kind: 'add', section: section.tone }">
              <i aria-hidden="true" class="pi pi-plus" /> {{ $t('addCategoryLabel') }}
            </button>
            <button class="action" :disabled="dirty || saving" :data-budget-opener="'add-' + section.tone" @click="addItem(section.tone, $event)">
              <i aria-hidden="true" class="pi pi-plus" /> {{ $t('add') }} {{ section.item }}
            </button>
          </h2>
          <div v-if="showExpandAll(section)" class="head">
            <button class="action expand" @click="toggle(section)">
              <i aria-hidden="true" :class="allOpen(section) ? 'pi pi-angle-double-up' : 'pi pi-angle-double-down'" />
              {{ allOpen(section) ? $t('collapseAll') : $t('expandAll') }}
            </button>
            <span>{{ $t('ofIncome') }}</span><span>{{ $t('amountLabel') }}</span>
          </div>
        </div>
        <p v-if="!section.groups.length" class="empty">{{ $t('no') }} {{ section.title.toLowerCase() }} {{ $t('planned') }}</p>
        <BudgetCards :state="state" @reset="reset" :groups="section.groups" :tone="section.tone" :display="display" :sheet="sheet"
          :switching="switching" :incomplete="incomplete" :color="name => groupColor(name, section.tone)" :is-open="name => isOpen(section, name)"
          @toggle="toggle(section, $event)" @add="(name, rows, event) => addItem(section.tone, event, name, rows)"
          @category="categoryEditor = $event" @remove="removing = $event" @edit="(row, event) => emit('open', { kind: 'occurrence', row }, event)" />
      </section>
      <section v-show="showPockets" class="panel pockets wt-card" :aria-label="$t('pockets')">
        <h2>{{ $t('pockets') }} <button class="action" :disabled="dirty" @click="editor = 'new'"><i aria-hidden="true" class="pi pi-plus" /> {{ $t('newPocket') }}</button></h2>
        <p v-if="!data.pockets.length" class="empty">{{ data.archived_pockets?.length ? $t('noActivePocketsThisMonth') : $t('setMoneyAsideEachMonthForSavingsInvestments') }}</p>
        <template v-else>
          <div v-for="p in pockets" :key="p.id" :data-pocket="p.id" class="line">
            <Glyph :name="p.name" type="pocket" :color="pocketColor?.(p.name)" />
            <div class="label">
              <button class="plan-item" :title="$t('manageOrRemovePocket')" :disabled="saving || dirty" @click="editor = p">{{ p.name }}</button>
              <small :class="{ danger: p.balance_cents < 0 }">{{ budgetMoney(p.balance_cents) }} {{ $t('balanceLabel') }} {{ share(amount(p.id)) }} {{ $t('ofIncomeLabel') }}</small>
              <small v-if="savedMonthOnly.has(p.id) && !changed(p.id)">{{ $t('thisMonthOnly') }}</small>
              <small v-if="p.deposits_cents">{{ $t('deposited') }} {{ budgetMoney(p.deposits_cents) }}</small>
              <button v-if="left > 0 && !incomplete" :disabled="saving" :aria-label="$t('allocateRestTo') + ' ' + p.name" class="action rest" @click="useOnce(p.id, amount(p.id) + left)">
                <i aria-hidden="true" class="pi pi-arrow-down-right" /> {{ $t('addRest') }}
              </button>
            </div>
            <SheetAmount :label="p.name" :cents="amount(p.id)" :draft="values[p.id]" :invalid="invalid.includes(p.id)" :disabled="saving || switching"
              :changed="changed(p.id)" recurring :saved-month-only="savedMonthOnly.has(p.id)" v-model:month-only="monthOnly[p.id]" @change="setAmount(p.id, $event)" />
            <button class="edit" :aria-label="$t('manage') + ' ' + p.name" :title="$t('manageOrRemovePocket')" :disabled="dirty" @click="editor = p"><i aria-hidden="true" class="pi pi-wallet" /></button>
          </div>
          <p class="empty">{{ $t('use') }} <i aria-hidden="true" class="pi pi-wallet" /> {{ $t('toRecordMovementsChangeATargetOrRemove') }}</p>
        </template>
        <details v-if="data.archived_pockets?.length && !term" class="archived">
          <summary>{{ $t('archivedPockets') }}{{ data.archived_pockets.length }})</summary>
          <div v-for="p in data.archived_pockets" :key="p.id" class="line">
            <div class="label">
              <span>{{ p.name }}</span>
              <small :class="{ danger: p.balance_cents < 0 }">{{ budgetMoney(p.balance_cents) }} {{ $t('balanceArchivedFrom') }} {{ monthName(p.archived_from) }}</small>
            </div>
            <button class="action" :aria-label="$t('manageArchived') + ' ' + p.name" :disabled="dirty" @click="editor = p">{{ $t('manage') }}</button>
          </div>
        </details>
      </section>
    </div>
    </div>
    <section v-if="skipped.length && !term" :aria-label="$t('skippedThisMonth')" class="panel wt-card mt-3">
      <h2>{{ $t('skippedThisMonth') }}</h2>
      <div v-for="item in skipped" :key="item.id" class="line">
        <span class="label">{{ item.label }}</span>
        <Button text :label="$t('restore')" :disabled="dirty" :aria-label="$t('restore') + ' ' + item.label" :data-budget-opener="'skipped:' + item.id" @click="emit('open', { kind: 'skipped', month, ruleId: item.id }, $event)" />
      </div>
    </section>
    <CategoryEditor v-if="categoryEditor" :action="categoryEditor" :state="state" :month="month"
      :visible-names="(categoryEditor.section === 'income' ? income : groups).map(([name]) => name)"
      :saving="saving" :conflict="conflict" :problem="problem" @close="closeDialog" @save="saveCategory" @reload="emit('reload')" />
    <RemoveItem v-if="removing" :row="removing" :state="state" :saving="saving" :conflict="conflict" :problem="problem"
      @close="closeDialog" @save="save" @reload="emit('reload')" />
    <RecurringRules v-if="managingRules" :state="state" :month="month" @close="managingRules = false" @reload="emit('reload')" />
    <PocketEditor v-if="editor" :pocket="editor === 'new' ? undefined : editor" :state="state" :month="month" :error="problem" :saving="saving" :conflict="conflict"
      @close="editor = undefined; discard()" @save="save" @reload="emit('reload')" />
  </div>
</template>

<style scoped>
.sheet { font-variant-numeric: tabular-nums; font-size: .875rem; }
.plan-context { display: flex; align-items: center; justify-content: end; gap: .75rem; margin-top: .55rem; }
.view-mode { display: flex; padding: .2rem; background: var(--wt-hover); border-radius: var(--wt-radius); margin-right: auto; }
.view-mode button { display: flex; align-items: center; justify-content: center; gap: .38rem; min-height: 2rem; padding: .38rem .72rem; color: var(--wt-text-muted); font-weight: 600; font-size: .825rem; border-radius: calc(var(--wt-radius) - .14rem); }
.view-mode button:hover { color: var(--wt-text); }
.view-mode button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-surface); box-shadow: 0 1px 3px #102f5c13; }
@media (max-width: 650px) {
  .plan-context:has(.view-mode) { flex-wrap: wrap; gap: .55rem; }
  .plan-context .view-mode ~ .plan-allocation { order: 2; flex: 0 0 100%; }
  .view-mode button { min-height: 2.45rem; padding-inline: .5rem; }
}
.plan-context .plan-allocation { margin: 0; flex: 1; }
.summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); overflow: hidden; }
.summary > div { padding: .85rem clamp(.8rem, 2vw, 1.65rem); overflow-wrap: anywhere; }
.summary > div + div { border-left: 1px solid var(--wt-surface-border); }
.summary span, h2, h3, .toolbar, .line, .action { display: flex; align-items: center; gap: .45rem; }
.summary span { font-size: .82rem; font-weight: 600; }
.summary i { font-size: 1rem; }
.summary strong { display: block; font-size: clamp(1.05rem, 2.2vw, 1.8rem); line-height: 1.3; letter-spacing: -.025em; margin-top: .25rem; }
.income { --ink: var(--wt-positive); }
.costs { --ink: var(--wt-danger); }
.pockets { --ink: var(--wt-accent); }
.summary .pockets { color: var(--wt-text); }
.summary .remainder { background: var(--wt-action); color: var(--wt-on-action); }
.summary .income, .summary .costs, .panel h2 { color: var(--ink); background: color-mix(in srgb, var(--ink) 8%, var(--wt-surface)); }
.summary .costs:last-child { background: var(--wt-danger-bg); }
.receipts { display: flex; flex-wrap: wrap; gap: .25rem .9rem; align-items: baseline; margin: .7rem .2rem .1rem; color: var(--wt-text-muted); font-size: .83rem; }
.receipts b { font-weight: 600; color: var(--wt-text); font-variant-numeric: tabular-nums; }
.toolbar { padding: .75rem 0; flex-wrap: wrap; }
.toolbar .edits { color: inherit; }
@media (max-width: 430px) { .toolbar .edits { display: none; } }
.toolbar > :first-child { margin-right: auto; font-size: .85rem; }
.toolbar span, small, .empty, .edit { color: var(--wt-text-muted); }
.toolbar.editing { position: sticky; top: 3.5rem; z-index: 4; background: var(--wt-bg); border-bottom: 1px solid var(--wt-surface-border); }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.14fr); grid-template-rows: auto 1fr; gap: 1rem; align-items: start; }
.panel.costs { grid-column: 2; grid-row: 1 / 3; }
.panel { overflow: hidden; }
.plan-details, .plan-lines { display: contents; }
.subtotal:focus-visible, .edit:focus-visible, .archived :focus-visible { outline-offset: -3px; }
.archived summary { padding: .8rem 1rem; border-top: 1px solid var(--wt-surface-border); cursor: pointer; color: var(--wt-text-muted); font-weight: 500; }
.archived .action { padding-inline: .85rem; min-height: 44px; }
h2 { padding: 0 .95rem; min-height: 2.85rem; font-size: 1rem; justify-content: space-between; font-weight: 700; }

.add-category { margin-left: auto; margin-right: .55rem; }
.section-heading { display: contents; }
.head .expand { font-size: .75rem; width: fit-content; }
.empty-category { flex: 1; min-width: 0; overflow-wrap: anywhere; padding-left: 1rem; font-size: .875rem; font-weight: 600; }
.panel:not(.pockets) { container-type: inline-size; --control: 2.25rem; }
.panel:not(.pockets) .edit { flex: none; width: var(--control); min-height: 2.5rem; }
.panel:not(.pockets) .with-label { width: auto; padding-inline: .5rem; font-size: .82rem; font-weight: 600; }
.panel:not(.pockets) .line { gap: 0; padding-right: 0; }
.panel:not(.pockets) .label { padding-right: .4rem; }
.panel:not(.pockets) .line :deep(.cell) { margin-right: .5rem; }
h3, .head { border-top: 1px solid var(--wt-surface-border); }
h3 { gap: 0; min-height: 2.75rem; background: color-mix(in srgb, var(--wt-hover) 45%, transparent); }
.add-cost { flex: none; color: var(--wt-accent); }
.head, .subtotal { display: grid; grid-template-columns: minmax(0, 1fr) auto 6.25rem; align-items: center; gap: .5rem; padding-left: 1rem; text-align: right; }
.head { padding-right: calc(3 * var(--control) + .5rem); font-size: .75rem; min-height: 2rem; color: var(--wt-text-muted); }
.subtotal span { text-align: left; }
.subtotal { flex: 1; padding-right: .5rem; font-size: .875rem; min-height: 2.85rem; font-weight: 600; }
.subtotal span { display: flex; align-items: center; gap: .55rem; }
.subtotal strong { font-weight: inherit; }
.subtotal small { font-weight: 500; font-size: .8125rem; }
.subtotal:hover, h3:has(.subtotal[aria-expanded=true]) { background: var(--wt-hover); }
.subtotal i { color: var(--wt-text-muted); font-size: .7rem; }
.subtotal, .label { min-width: 0; overflow-wrap: anywhere; }
.line { scroll-margin-block: 11rem 5rem; flex-wrap: wrap; }
.line { padding: .32rem .15rem .32rem 1rem; border-top: 1px solid var(--wt-surface-border); gap: .35rem; }
.label { flex: 1; }
small { display: block; font-size: .75rem; }
.action { color: var(--wt-accent); font-size: .82rem; font-weight: 600; min-height: 2rem; }
.action:enabled:hover { text-decoration: underline; }
.edit { width: 2.75rem; min-height: 2.75rem; border-radius: 4px; }
.edit:enabled:hover { background: var(--wt-hover); color: var(--wt-accent); }
.remove:enabled:hover { background: var(--wt-danger-bg); color: var(--wt-danger); }
.add-cost:enabled:hover { background: var(--wt-action); color: var(--wt-on-action); }
button:disabled { opacity: .45; }
button:enabled { cursor: pointer; }
i { font-size: .84em; }
.empty { padding: .85rem 1rem; font-size: .85rem; }
.danger { color: var(--wt-danger); }
@media (min-width: 1150px) {
  .columns { grid-template-columns: minmax(0, 1fr) minmax(0, 1.03fr) minmax(0, .97fr); grid-template-rows: auto; }
  .panel.costs { grid-row: auto; }
  .line { padding-block: .2rem; }
  .pockets .line { padding-block: .55rem; }
}
@media (min-width: 900px) and (max-width: 1149px), (min-width: 1440px) {
  .pockets .label { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
  .pockets .label small { grid-column: 1; }
  .rest { grid-column: 2; grid-row: 1 / 3; padding-right: .4rem; }
}
@media (max-width: 799px) {
  .columns { display: flex; flex-direction: column; align-items: stretch; }
  .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .toolbar > :first-child { width: 100%; }
  .toolbar :deep(.p-button) { flex: 1; font-size: .8rem; padding-inline: .3rem; }
  .line { padding-left: .6rem; }
  .head, .subtotal { padding-block: .3rem; padding-left: .6rem; grid-template-columns: minmax(0, 1fr) auto 5.25rem; gap: .35rem; }
  .panel.pockets { order: 1; }
}
@container (min-width: 341px) {
  .panel:not(.pockets) .line :deep(.cell) { margin-right: calc(var(--control) + .1rem); }
}
@container (max-width: 425px) {
  .head, .subtotal { grid-template-columns: minmax(0, 1fr) 5.5rem; padding-left: .65rem; gap: .25rem; }
  .head span:nth-child(2), .subtotal small { display: none; }
  .add-category { margin-right: 0; }
  h2 { padding-inline: .65rem; }
}
@container (max-width: 340px) {
  h2 { flex-wrap: wrap; column-gap: .35rem; padding-block: .35rem; }
  h2 .action { font-size: .76rem; gap: .25rem; }
  .head { display: flex; padding-right: .5rem; }
  .head span { display: none; }
  .subtotal { grid-template-columns: minmax(0, 1fr); gap: 0; text-align: left; }
  .subtotal strong { padding-left: 1.25rem; font-size: .8rem; }
  .empty-category { padding-left: .65rem; }
}
</style>
