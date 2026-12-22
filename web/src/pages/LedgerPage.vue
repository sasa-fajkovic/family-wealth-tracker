<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeftRight, ArrowRight, Plus } from '@lucide/vue'
import Button from 'primevue/button'
import { deleteMovement } from '../api/client'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { refreshBudget, useBudgetMonth } from '../composables/useBudgetMonth'
import { useDangerConfirm } from '../composables/useDangerConfirm'
import BudgetActions, { type LineAction } from '../design/family/BudgetActions.vue'
import { partLabels, planParts, type PlanPart } from '../design/plan'
import PlanIcon from '../design/PlanIcon.vue'
import { tr } from '../i18n'
import type { LedgerLine } from '../types/budget'
import { budgetMoney, monthName } from '../utils/budget'
import { endLabel } from '../utils/budgetMoves'
import { formatDay } from '../utils/format'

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
const filterBar = ref<HTMLElement>()
const partKinds = { income: ['income'], costs: ['cost', 'spent'], pockets: ['pocket'], wealth: ['wealth'] }
const inPart = ({ from, to }: LedgerLine, part: PlanPart) => [from.kind, to.kind].some(kind => partKinds[part].includes(kind))
const lines = computed(() => (data.value?.ledger ?? []).filter(line => {
  if (filter.value === 'all') return true
  return filter.value === 'moves' ? line.source === 'move' : inPart(line, filter.value)
}))
const planPart = (line: LedgerLine) => planParts.find(part => inPart(line, part))!
const planLink = ({ id, source }: LedgerLine) => source === 'plan'
  ? { path: '/budget', query: { month: month.value, focus: id.slice(0, id.lastIndexOf(':')) } } : undefined

function add(event: Event) {
  show({ kind: 'budget', month: month.value, form: 'move' }, event.currentTarget as HTMLElement)
}
async function remove(line: LedgerLine) {
  if (!await confirm({ title: tr('deleteThisMove'), message: tr('deleteMoveDetails', { amount: budgetMoney(line.amount_cents) }), action: tr('deleteLabel') })) return
  problem.value = ''
  try {
    await deleteMovement(line.id)
    await refreshBudget()
    filterBar.value?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus()
  } catch (cause) {
    problem.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}
function actions(line: LedgerLine): LineAction[] {
  return [
    { label: tr('edit'), icon: 'pencil', run: opener => show({ kind: 'budget', month: month.value, form: 'move', id: line.id }, opener) },
    { label: tr('deleteLabel'), icon: 'trash', danger: true, run: () => void remove(line) },
  ]
}
const describe = (line: LedgerLine) => `${endLabel(line.from)} ${tr('movedTo')} ${endLabel(line.to)}`
</script>

<template>
  <BudgetLayout :month="month" :switching="switching" :data="data" @select="selectMonth">
    <template v-if="data" #tools>
      <Button @click="add"><Plus aria-hidden="true" />{{ $t('addAMove') }}</Button>
    </template>
    <p v-if="error || problem" role="alert" class="plan-error">{{ error || problem }} <Button v-if="error" :label="$t('retry')" text @click="reload" /></p>
    <p v-if="!data && !error" role="status">{{ $t('loadingBudget') }}</p>
    <template v-if="data">
      <div ref="filterBar" class="ledger-filters" role="group" :aria-label="$t('show')">
        <button v-for="name in filters" :key="name" type="button" :aria-pressed="filter === name" @click="choose(name)">{{ $t(labels[name]) }}</button>
      </div>
      <section class="wt-card ledger">
        <p v-if="!lines.length" class="wt-empty">{{ $t('nothingHereIn', { month: monthName(data.month) }) }}</p>
        <table v-else>
          <caption class="sr-only">{{ $t('ledger') }} {{ monthName(data.month) }}</caption>
          <thead><tr><th>{{ $t('date') }}</th><th>{{ $t('fromTo') }}</th><th>{{ $t('note') }}</th><th>{{ $t('amountLabel') }}</th><td /></tr></thead>
          <tbody>
            <tr v-for="line in lines" :key="line.id">
              <td class="ledger-date">{{ line.date ? formatDay(line.date) : $t('noDay') }}</td>
              <td class="ledger-ends">
                <ArrowLeftRight v-if="line.source === 'move'" class="plan-icon" aria-hidden="true" />
                <PlanIcon v-else :part="planPart(line)" />
                <component :is="line.source === 'plan' ? 'RouterLink' : 'span'" :to="planLink(line)" :title="line.source === 'plan' ? $t('openInPlan') : undefined">
                  {{ endLabel(line.from) }} <ArrowRight class="to" :aria-label="$t('movedTo')" /> {{ endLabel(line.to) }}
                </component>
              </td>
              <td class="ledger-note">{{ line.note || line.to.category && line.to.kind === 'cost' && line.to.category || '' }}</td>
              <td class="ledger-amount">{{ budgetMoney(line.amount_cents) }}</td>
              <td class="ledger-more"><BudgetActions v-if="line.source === 'move'" :name="describe(line)" :actions="actions(line)" /></td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </BudgetLayout>
</template>

<style scoped>
.ledger-filters { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: var(--budget-gap); }
.ledger-filters button { min-height: 2.2rem; padding: .3rem .95rem; border: 1px solid var(--wt-surface-border); border-radius: 2rem; background: var(--wt-surface); color: var(--wt-control-text); font-size: .85rem; font-weight: 570; }
.ledger-filters button:hover { border-color: var(--wt-accent); }
.ledger-filters button[aria-pressed=true] { background: var(--wt-action); border-color: var(--wt-action); color: var(--wt-on-action); }
.ledger { padding: .3rem var(--panel-pad) .6rem; }
table { width: 100%; border-collapse: collapse; font-size: .9rem; }
th { padding: .65rem 0 .5rem; color: var(--wt-text-muted); font-size: .79rem; font-weight: 570; text-align: left; }
td { height: 2.85rem; padding: .3rem 0; border-top: 1px solid var(--wt-surface-border); }
thead td { height: auto; border: 0; }
:is(th,td) + :is(th,td) { padding-left: 1rem; }
th:nth-child(4), .ledger-amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ledger-date { width: 6.5rem; color: var(--wt-text-muted); white-space: nowrap; }
.ledger-ends .plan-icon { float: left; width: 1.05rem; height: 1.05rem; margin: .16rem .7rem 0 0; }
.ledger-ends > :is(a,span) { display: block; overflow: hidden; font-weight: 570; overflow-wrap: anywhere; }
.ledger-ends a:hover { color: var(--wt-accent); text-decoration: underline; text-underline-offset: .2em; }
.ledger-ends .to { display: inline; width: .9rem; height: .9rem; margin-inline: .15rem; vertical-align: -.12em; color: var(--wt-text-muted); }
.ledger-note { color: var(--wt-text-muted); overflow-wrap: anywhere; }
.ledger-amount { font-weight: 650; }
.ledger td.ledger-more { width: 2.6rem; padding-left: .4rem; }
@media (max-width: 767px) {
  .ledger-filters button { min-height: 2.6rem; padding-inline: .85rem; }
  .ledger { padding: .2rem .9rem .4rem; }
  thead { display: none; }
  tr { display: grid; grid-template-columns: auto minmax(0,1fr) auto auto; align-items: center; gap: .1rem .6rem; padding-block: .6rem; }
  tr + tr { border-top: 1px solid var(--wt-surface-border); }
  .ledger tbody td { width: auto; height: auto; padding: 0; border: 0; }
  .ledger-ends { grid-area: 1/1/2/3; }
  .ledger-amount { grid-area: 1/3; }
  .ledger-amount:has(+ .ledger-more:empty) { grid-column: 3/5; }
  .ledger tbody .ledger-date { grid-area: 2/1; padding-left: 1.75rem; font-size: .8rem; }
  .ledger-note { grid-area: 2/2/3/4; font-size: .8rem; }
  .ledger tbody .ledger-more { grid-area: 1/4/3/5; margin-right: -.6rem; }
  .ledger tbody .ledger-more:empty { display: none; }
}
</style>
