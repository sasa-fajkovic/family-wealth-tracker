<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import BudgetEditor from '../components/budget/BudgetEditor.vue'
import BudgetMonthNav from '../components/budget/BudgetMonthNav.vue'
import PageShell from '../components/ui/PageShell.vue'
import { useBudgetMonth } from '../composables/useBudgetMonth'
import type { BudgetBucket, BudgetOccurrence } from '../types/budget'
import { activeRevision, budgetGroups, budgetMoney, monthName } from '../utils/budget'

const { month, selectMonth, data, state, target, openEditor, error, reload } = useBudgetMonth()
const sources = { rule: 'Rule', override: 'This month', 'one-off': 'One-off' }
const buckets: BudgetBucket[] = ['income', 'fixed', 'flexible']
const groups = computed(() => buckets.map(bucket => ({
  bucket, name: budgetGroups[bucket], rows: data.value?.occurrences.filter(row => row.bucket === bucket) ?? [],
})))
const skipped = computed(() => (state.value?.budget.rules ?? []).filter(rule =>
  (!rule.end_from || rule.end_from > month.value) && rule.exceptions.some(edit => edit.month === month.value && 'skip' in edit),
).map(rule => ({ id: rule.id, label: activeRevision(rule, month.value)?.label })))
const dateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
function dateLabel(row: BudgetOccurrence) {
  return row.date ? `${dateFormat.format(new Date(row.date + 'T00:00:00Z'))} · ${row.confidence === 'known' ? 'Known' : 'Estimated'}` : 'Unscheduled'
}
</script>

<template>
  <PageShell>
    <main class="max-w-6xl mx-auto">
      <header class="flex flex-wrap justify-between items-end gap-3 mb-5">
        <h1 class="m-0 text-2xl font-bold tracking-tight">Monthly budget</h1>
        <BudgetMonthNav :month="month" @select="selectMonth" />
      </header>
      <p v-if="error" role="alert">{{ error }} <Button label="Retry" text @click="reload" /></p>
      <p v-else-if="!data" role="status">Loading budget…</p>
      <template v-else>
        <section aria-label="Planned totals" class="wt-metrics grid-cols-2 lg:grid-cols-4 mb-6">
          <div v-for="group in groups" :key="group.bucket" class="wt-metric-card">
            <div class="budget-muted text-sm">{{ group.name }}</div>
            <strong class="metric">{{ budgetMoney(data.totals[`${group.bucket}_cents`]) }}</strong>
          </div>
          <div class="wt-metric-card" data-testid="budget-remaining">
            <div class="text-sm">What’s left</div>
            <strong class="metric" :class="data.totals.remaining_cents < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-800 dark:text-emerald-200'">{{ budgetMoney(data.totals.remaining_cents) }}</strong>
          </div>
        </section>
        <div class="flex flex-wrap justify-between items-center gap-3 mb-3">
          <h2 class="m-0 text-xl">{{ monthName(month) }}</h2>
          <div class="flex flex-wrap gap-2">
            <Button icon="pi pi-plus" label="Recurring rule" data-budget-opener="new-rule" @click="openEditor({ kind: 'new-rule', month }, $event)" />
            <Button icon="pi pi-plus" label="One-off item" severity="secondary" data-budget-opener="new-one-off" @click="openEditor({ kind: 'new-one-off', month }, $event)" />
          </div>
        </div>
        <div v-if="!data.occurrences.length" class="wt-card p-5">
          <strong>No items planned for this month</strong>
          <p class="mb-0 mt-1 text-sm budget-muted">Add a recurring rule for regular income or costs, or a one-off item for a single month.</p>
        </div>
        <section v-for="group in groups.filter(g => g.rows.length)" :key="group.bucket" class="wt-card mb-3 overflow-hidden" :aria-label="group.name">
          <h3 class="group-title">{{ group.name }}</h3>
          <div v-for="row in group.rows" :key="row.id" class="budget-row" :data-occurrence-id="row.id">
            <div class="min-w-0">
              <strong class="item-name">{{ row.label }}</strong>
              <div class="budget-muted text-sm break-words">{{ row.category }} · {{ sources[row.source] }}<span v-if="row.scheduled_month !== row.month"> · From {{ monthName(row.scheduled_month) }}</span></div>
            </div>
            <span class="item-date">{{ dateLabel(row) }}</span>
            <strong class="item-amount">{{ budgetMoney(row.amount_cents) }}</strong>
            <Button text icon="pi pi-pencil" :aria-label="row.month === row.scheduled_month ? `Edit ${row.label}` : `Edit ${row.label} from ${monthName(row.scheduled_month)}`" class="item-edit wt-touch-target" :data-budget-opener="row.id" @click="openEditor({ kind: 'occurrence', row }, $event)" />
          </div>
        </section>
        <section v-if="skipped.length" aria-label="Skipped this month" class="wt-card mb-3">
          <h3 class="group-title">Skipped this month</h3>
          <div v-for="item in skipped" :key="item.id" class="px-4 py-1 flex justify-between gap-3 items-center">
            <span class="break-words min-w-0">{{ item.label }}</span>
            <Button class="restore-action" text label="Restore" :aria-label="`Restore ${item.label}`" :data-budget-opener="`skipped:${item.id}`" @click="openEditor({ kind: 'skipped', month, ruleId: item.id }, $event)" />
          </div>
        </section>
      </template>
      <BudgetEditor v-if="target && state" :state="state" :target="target" @close="target = undefined" @reload="reload" />
    </main>
  </PageShell>
</template>

<style scoped>
.budget-muted, .item-date { color: #52525b; }
.p-dark .budget-muted, .p-dark .item-date { color: #a1a1aa; }
.metric { display: block; margin-top: .3rem; font-size: clamp(1.05rem, 2.2vw, 1.65rem); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.group-title { margin: 0; padding: .8rem 1rem; font-size: .95rem; }
.budget-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(8rem, .45fr) minmax(6rem, auto) 44px; gap: .75rem; align-items: center; padding: .45rem .75rem .45rem 1rem; border-top: 1px solid var(--wt-surface-border); }
.item-name, .item-amount { overflow-wrap: anywhere; }
.item-amount { text-align: right; font-variant-numeric: tabular-nums; }
.item-date { font-size: .875rem; }
.item-edit.p-button, .restore-action.p-button { min-width: 44px; min-height: 44px; }
@media (max-width: 639px) {
  .budget-row { grid-template-columns: minmax(0, 1fr) minmax(0, auto) 44px; gap: .15rem .5rem; padding: .65rem .5rem .65rem .8rem; }
  .item-date { grid-area: 2 / 1 / 3 / 3; }
  .item-amount { grid-area: 1 / 2; max-width: 8rem; }
  .item-edit { grid-area: 1 / 3 / 3 / 4; }
}
</style>
