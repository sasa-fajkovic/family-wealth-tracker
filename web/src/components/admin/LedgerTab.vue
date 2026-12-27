<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeftRight, ArrowRight, ListFilter } from '@lucide/vue'
import Button from 'primevue/button'
import Select from 'primevue/select'
import { deleteMovement } from '../../api/client'
import BudgetLayout from '../budget/BudgetLayout.vue'
import { useActionDialog } from '../../composables/useActionDialog'
import { refreshBudget, useBudgetMonth } from '../../composables/useBudgetMonth'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import BudgetActions, { type LineAction } from '../../design/family/BudgetActions.vue'
import { partLabels, planParts, type PlanPart } from '../../design/plan'
import PlanIcon from '../../design/PlanIcon.vue'
import { onPhone } from '../../design/size'
import { tr } from '../../i18n'
import type { LedgerLine } from '../../types/budget'
import { budgetMoney, monthName } from '../../utils/budget'
import { endLabel, lineForm } from '../../utils/budgetMoves'
import { formatDay } from '../../utils/format'

const filters = ['all', ...planParts, 'moves'] as const
const labels = { all: 'all', ...partLabels, moves: 'moves' } as const
const route = useRoute()
const router = useRouter()
const { show } = useActionDialog()
const confirm = useDangerConfirm()
const { month, selectMonth, data, switching, error, reload } = useBudgetMonth()
const filter = computed(() => filters.find(name => name === route.query.show) ?? 'all')
const problem = ref('')
const choose = (show: typeof filters[number]) => router.replace({ query: { ...route.query, show: show === 'all' ? undefined : show } })
const choices = computed(() => filters.map(name => ({ name, label: tr(labels[name]) })))
const partKinds = { income: ['income'], costs: ['cost', 'spent'], pockets: ['pocket'], wealth: ['wealth'] }
const inPart = ({ from, to }: LedgerLine, part: PlanPart) => [from.kind, to.kind].some(kind => partKinds[part].includes(kind))
const lines = computed(() => (data.value?.ledger ?? []).filter(line => {
  if (filter.value === 'all') return true
  return filter.value === 'moves' ? line.source === 'move' : inPart(line, filter.value)
}))
const planPart = (line: LedgerLine) => planParts.find(part => inPart(line, part))!

function open(line: LedgerLine, opener: HTMLElement) {
  show({ kind: 'budget', month: month.value, ...lineForm(line) }, opener)
}
function openRow(line: LedgerLine, event: Event) {
  open(line, (event.currentTarget as HTMLElement).querySelector('button')!)
}
async function remove(line: LedgerLine) {
  if (!await confirm({ title: tr('deleteThisMove'), message: tr('deleteMoveDetails', { amount: budgetMoney(line.amount_cents) }), action: tr('deleteLabel') })) return
  problem.value = ''
  try {
    await deleteMovement(line.id)
    await refreshBudget()
    document.querySelector<HTMLElement>('.ledger-filters [aria-pressed=true], .ledger-filter [role=combobox]')?.focus()
  } catch (cause) {
    problem.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}
function actions(line: LedgerLine): LineAction[] {
  return [
    { label: tr('edit'), icon: 'pencil', run: opener => open(line, opener) },
    { label: tr('deleteLabel'), icon: 'trash', danger: true, run: () => void remove(line) },
  ]
}
const describe = (line: LedgerLine) => `${endLabel(line.from)} ${tr('movedTo')} ${endLabel(line.to)}`
</script>

<template>
  <BudgetLayout inside :month="month" :switching="switching" :data="data" @select="selectMonth">
    <template v-if="data" #tools>
      <div v-if="!onPhone" class="ledger-filters" role="group" :aria-label="$t('show')">
        <button v-for="name in filters" :key="name" type="button" :aria-pressed="filter === name" @click="choose(name)">{{ $t(labels[name]) }}</button>
      </div>
      <Select v-else class="ledger-filter" :class="{ filtered: filter !== 'all' }" :model-value="filter" :options="choices" option-value="name" option-label="label" :aria-label="$t('show')" scroll-height="none" @update:model-value="choose">
        <template #dropdownicon><ListFilter aria-hidden="true" /></template>
      </Select>
    </template>
    <p v-if="error || problem" role="alert" class="plan-error">{{ error || problem }} <Button v-if="error" :label="$t('retry')" text @click="reload" /></p>
    <p v-if="!data && !error" role="status">{{ $t('loadingBudget') }}</p>
    <template v-if="data">
      <section class="wt-card ledger">
        <p v-if="!lines.length" class="wt-empty">{{ $t('nothingHereIn', { month: monthName(data.month) }) }}</p>
        <table v-else>
          <caption class="sr-only">{{ $t('ledger') }} {{ monthName(data.month) }}</caption>
          <thead><tr><th>{{ $t('date') }}</th><th>{{ $t('fromTo') }}</th><th>{{ $t('note') }}</th><th>{{ $t('amountLabel') }}</th><td /></tr></thead>
          <tbody>
            <tr v-for="line in lines" :key="line.id" @click="openRow(line, $event)">
              <td class="ledger-date">{{ line.date ? formatDay(line.date) : $t('noDay') }}</td>
              <td class="ledger-ends">
                <ArrowLeftRight v-if="line.source === 'move'" class="plan-icon" aria-hidden="true" />
                <PlanIcon v-else :part="planPart(line)" />
                <button type="button" aria-haspopup="dialog">
                  <span :class="{ rest: line.from.kind === 'available' }">{{ endLabel(line.from) }}</span>
                  <ArrowRight class="to" :aria-label="$t('movedTo')" />
                  <span :class="{ rest: line.to.kind === 'available' }">{{ endLabel(line.to) }}</span>
                </button>
              </td>
              <td class="ledger-note note-text">{{ line.note || line.to.category && line.to.kind === 'cost' && line.to.category || '' }}</td>
              <td class="ledger-amount">{{ budgetMoney(line.amount_cents) }}</td>
              <td class="ledger-more" @click.stop><BudgetActions v-if="line.source === 'move'" :name="describe(line)" :actions="actions(line)" /></td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </BudgetLayout>
</template>

<style scoped>
.ledger-filters { display: flex; flex-wrap: wrap; gap: .4rem; }
.ledger-filters button { min-height: 2.2rem; padding: .3rem .95rem; border: 1px solid var(--wt-surface-border); border-radius: 2rem; background: var(--wt-surface); color: var(--wt-control-text); font-size: .85rem; font-weight: 570; }
.ledger-filters button:hover { border-color: var(--wt-accent); }
.ledger-filters button[aria-pressed=true] { background: var(--wt-selected); border-color: transparent; color: var(--wt-accent); font-weight: 650; }
.ledger-filter { position: relative; width: 2.75rem; border: 0; background: none; }
.ledger-filter :deep(.p-select-label) { position: absolute; inset: 0; width: auto; opacity: 0; }
.ledger-filter :deep(.p-select-dropdown) { justify-content: center; width: 100%; padding: 0; }
.ledger-filter.filtered :deep(.p-select-dropdown) { color: var(--wt-accent); }
.ledger-filter.filtered::after { content: ''; position: absolute; top: .55rem; right: .5rem; width: .5rem; height: .5rem; border-radius: 50%; background: var(--wt-action); pointer-events: none; }
.ledger { --row-pad: .7rem; padding: .3rem calc(var(--panel-pad) - var(--row-pad)) .6rem; }
table { width: 100%; border-collapse: collapse; font-size: .9rem; }
th { padding: .65rem 0 .5rem; color: var(--wt-text-muted); font-size: .79rem; font-weight: 570; text-align: left; }
td { padding: .68rem 0; border-top: 1px solid var(--wt-surface-border); vertical-align: baseline; }
thead td { border: 0; }
:is(th,td) + :is(th,td) { padding-left: 1rem; }
:is(th,td):first-child { padding-left: var(--row-pad); }
tbody tr { cursor: pointer; }
tbody tr:hover { background: var(--wt-hover); }
th:nth-child(4), .ledger-amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ledger-date { width: 6.5rem; color: var(--wt-text-muted); white-space: nowrap; }
.ledger-ends .plan-icon { float: left; width: 1.05rem; height: 1.05rem; margin: .16rem .7rem 0 0; }
.ledger-ends button { display: block; border-radius: .3rem; font-weight: 600; text-align: left; overflow-wrap: anywhere; }
.ledger-ends .rest { color: var(--wt-text-muted); font-weight: 450; }
.ledger-ends .to { display: inline; width: .9rem; height: .9rem; margin-inline: .4rem; vertical-align: -.12em; color: var(--wt-text-muted); }
.ledger-note { color: var(--wt-text-muted); overflow-wrap: anywhere; }
.ledger-amount { font-weight: 650; }
.ledger td.ledger-more { width: 2.6rem; padding: .32rem 0 0 .4rem; vertical-align: top; }
@media (max-width: 767px) {
  .ledger { --row-pad: 0rem; padding: .2rem .9rem .4rem; }
  thead { display: none; }
  tr { display: grid; grid-template-columns: auto minmax(0,1fr) auto; align-items: start; gap: .15rem .6rem; padding-block: .6rem; }
  tr + tr { border-top: 1px solid var(--wt-surface-border); }
  .ledger tbody td { width: auto; padding: 0; border: 0; }
  .ledger-ends { grid-area: 1/1/2/3; }
  .ledger-amount { grid-area: 1/3; }
  .ledger tbody .ledger-date { grid-area: 2/1; padding-left: 1.75rem; font-size: .8rem; }
  .ledger-note { grid-area: 2/2/3/4; font-size: .8rem; }
  .ledger-note:has(+ * + .ledger-more button) { padding-right: 2.6rem; }
  .ledger tbody .ledger-more { grid-area: 2/3; justify-self: end; margin: -.8rem -.8rem -.8rem 0; }
  .ledger tbody .ledger-more:empty { display: none; }
}
</style>
