<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeftRight, ArrowRight, Copy, Plus, TrendingDown, TrendingUp } from '@lucide/vue'
import PageShell from '../components/ui/PageShell.vue'
import MonthPicker from '../components/ui/MonthPicker.vue'
import NoteMark from '../components/budget/NoteMark.vue'
import PaymentMark from '../components/budget/PaymentMark.vue'
import { budgetMoney, currentMonth, signedMoney } from '../utils/budget'
import { fullTotals, unplannedItems } from '../utils/budgetAmounts'
import { formatDay, formatEur, formatMonth, formatSignedEur } from '../utils/format'
import { useHousehold } from '../composables/useHousehold'
import { allocationLabel } from '../design/flow'
import { paidFromPockets, partLabels, planParts } from '../design/plan'
import { pocketColors } from '../design/planColors'
import PlanIcon from '../design/PlanIcon.vue'
import Season from '../design/family/Season.vue'
import EnvelopeList from '../design/family/EnvelopeList.vue'
import ChartTop from '../design/wealth/ChartTop.vue'
import WealthFigure from '../design/wealth/WealthFigure.vue'
import WideChart from '../design/wealth/WideChart.vue'
import '../design/family/home.css'

const { month, selectMonth, summary, plan, points, wealth, change, coverage, period, payments, categories, errors, refresh } = useHousehold()
const router = useRouter()
const empty = computed(() => !!plan.value && !plan.value.filled && !plan.value.income.length)
const target = (path: string, query: Record<string,string> = {}) => ({ path, query: { month: month.value, ...query } })
const totals = computed(() => plan.value && fullTotals(plan.value))
const left = computed(() => totals.value?.left_cents ?? 0)
const moved = computed(() => totals.value ? totals.value.moved_in_cents - totals.value.moved_out_cents : 0)
const fromPockets = computed(() => totals.value?.from_pockets_cents ?? 0)
const available = computed(() => (totals.value?.income_cents ?? 0) + fromPockets.value + Math.max(0, moved.value))
const tones = { costs: 'var(--chart-out)', pockets: 'var(--chart-fund)', wealth: 'var(--chart-blue)', moved: 'var(--chart-gold)', left: 'var(--wt-surface-border)' }
const rows = computed(() => [
  ...planParts.flatMap(part => [
    { id: part, label: tr(partLabels[part]), cents: totals.value?.[`${part}_cents`] ?? 0, to: target('/budget', { focus: part }) },
    ...part === 'income' && fromPockets.value ? [{ id: 'fromPockets' as const, label: tr('fromPockets'), cents: fromPockets.value, to: target('/budget', { focus: 'moves' }) }] : [],
  ]),
  ...moved.value ? [{ id: 'moved' as const, label: tr(moved.value > 0 ? 'movedIn' : 'movedOut'), cents: moved.value, to: target('/ledger', { show: 'moves' }) }] : [],
  { id: 'left' as const, label: tr(left.value < 0 ? 'morePlannedThanIncome' : 'incomeLeft'), cents: left.value, to: target('/budget') },
])
const slices = computed(() => rows.value.flatMap(({ id, cents }) => {
  const value = id === 'moved' ? -cents : cents
  return id === 'income' || id === 'fromPockets' || value < 0 ? [] : [{ id, value, color: tones[id], share: allocationLabel(available.value, value) }]
}))
const share = (id: string) => slices.value.find(slice => slice.id === id)?.share
const invested = computed(() => plan.value ? [...plan.value.wealth, ...unplannedItems(plan.value)].map(row => ({ ...row, amount_cents: row.amount_cents + paidFromPockets(row) })).filter(row => row.amount_cents) : [])
const active = ref<string>()
function point(event: PointerEvent, id?: string) {
  if (event.pointerType !== 'touch') active.value = id
}
function focus(event: FocusEvent, id: string) {
  if ((event.target as HTMLElement).matches(':focus-visible')) active.value = id
}
function follow(id: string) {
  const row = rows.value.find(row => row.id === id)
  if (row) void router.push(row.to)
}
const costs = computed(() => categories.value.map(({ id, name, total, color, rows }) => ({ id, label: name, amount: total, color, icon: rows[0].category_icon })))
const pockets = computed(() => {
  const rows = plan.value?.pockets.filter(row => !row.archived) ?? []
  const color = pocketColors(rows)
  return rows.map(row => ({ id: row.id, label: row.name, amount: row.balance_cents, color: color(row), icon: row.icon, iconColor: row.icon_color }))
})
const chart = computed(() => {
  const recent = points.value.slice(-12)
  return recent.length ? { months: recent.map(({ month }) => month), values: recent.map(({ value }) => value), today: recent.length - 1 } : undefined
})
const waiting = computed(() => !summary.value && !errors.value.length)
const shown = computed(() => payments.value.slice(0, 5).map(row => ({ ...row, to: plan.value?.filled ? target('/budget', { item: row.id }) : target('/calendar') })))
</script>

<template>
  <PageShell class="family-home wide-page">
    <h1 class="sr-only">{{ $t('home') }}</h1>
    <p v-if="errors.length" role="alert">{{ errors.join(' ') }} <button class="family-text-link" @click="refresh">{{ $t('tryAgain') }}</button></p>
    <ChartTop class="worth" :charted="!!chart || waiting">
      <template #figures>
        <WealthFigure :label="$t('netWorthLabel')" :amount="formatEur(wealth ?? null)" data-testid="home-net-worth">
          <span class="worth-change">
            <span v-if="change === 0">{{ $t('noChange') }}</span>
            <b v-else-if="change != null" :class="{ warning: change < 0 }">
              <component :is="change < 0 ? TrendingDown : TrendingUp" />{{ formatSignedEur(change) }}
            </b>
            <span v-if="summary">{{ $t(change != null ? 'in' : 'asOf') }} {{ formatMonth(period) }}</span>
            <RouterLink v-if="coverage && coverage.observed < coverage.total" class="missing-balances"
              :to="target('/monthly-update', { month: period, missing: '1' })">
              {{ coverage.observed }} {{ $t('of') }} {{ coverage.total }} {{ $t('recordedEnterMissing') }}
            </RouterLink>
          </span>
        </WealthFigure>
      </template>
      <template #tools>
        <div class="worth-tools">
          <Season :month="month" />
          <MonthPicker :month="month" :label="$t('planMonth')" @select="selectMonth" />
        </div>
      </template>
      <template #default="{ covers }">
        <WideChart v-if="chart" :label="$t('monthlyNetWorthUseArrowsToExploreEnter')" v-bind="chart" :covers="covers" @open="router.push({ path: '/analytics', query: { focus: $event } })" />
        <div v-else-if="waiting" class="worth-wait" />
        <RouterLink v-else-if="summary && !coverage?.total" class="family-text-link" :to="target('/monthly-update', { month: period })"><Plus />{{ $t('enterBalances') }}</RouterLink>
      </template>
    </ChartTop>
    <div class="family-grid wide-field" :class="{ 'no-plan': empty }">
      <section class="wt-card family-panel overview" :aria-busy="!plan && !errors.length">
        <header>
          <h2>{{ empty ? $t('startABudget') : $t('moneyInOut') }}</h2>
          <RouterLink :to="target('/budget')">{{ $t('openBudget') }}<ArrowRight /></RouterLink>
        </header>
        <div v-if="empty" class="fresh-month">
          <h3>{{ formatMonth(month) }}</h3>
          <p>{{ plan?.copy_from ? $t('emptyMonthDetails') : $t('firstMonthDetails') }}</p>
          <div>
            <ActionLink v-if="plan?.copy_from" class="begin" :to="target('/budget', { copy: plan.copy_from })">
              <Copy />{{ $t('copyMonth', { month: formatMonth(plan.copy_from) }) }}
            </ActionLink>
            <ActionLink class="family-text-link" :to="target('/budget', { add: 'income' })"><Plus />{{ $t('addIncome') }}</ActionLink>
          </div>
        </div>
        <div v-else class="money-summary">
          <p class="money-share"><strong :class="{ warning: left < 0 }">{{ allocationLabel(available, available - left) }}</strong> {{ plan && available <= 0 ? $t('noIncome') : $t('allocatedLabel') }}</p>
          <div class="money-bar" :class="{ picked: slices.some(slice => slice.value && slice.id === active) }" aria-hidden="true" @pointerleave="point($event)">
            <template v-for="slice in slices" :key="slice.id">
              <i v-if="slice.value" :class="{ active: active === slice.id }" :style="{ flexGrow: slice.value, background: slice.color }" @pointerenter="point($event, slice.id)" @click="follow(slice.id)" />
            </template>
          </div>
          <div class="money-lines">
            <div v-for="row in rows" :key="row.id" @pointerenter="point($event, row.id)" @pointerleave="active = undefined"
              @focusin="focus($event, row.id)" @focusout="active = undefined" @keydown.esc="active = undefined">
              <RouterLink :to="row.to" :class="{ 'money-left': row.id === 'left', warning: row.id === 'left' && left < 0, active: active === row.id }"
                :aria-describedby="row.id === 'wealth' && invested.length ? 'invested-lines' : undefined">
                <span><ArrowLeftRight v-if="row.id === 'moved'" class="plan-icon" aria-hidden="true" /><PlanIcon v-else :part="row.id === 'fromPockets' ? 'pockets' : row.id" />{{ row.label }}</span>
                <small>{{ available > 0 ? share(row.id) : '' }}</small>
                <b>{{ !totals ? '—' : row.id === 'moved' ? signedMoney(row.cents) : budgetMoney(row.cents) }}</b>
              </RouterLink>
              <div v-if="row.id === 'wealth' && invested.length" v-show="active === 'wealth'" id="invested-lines" role="tooltip" class="invested-lines">
                <p v-for="line in invested" :key="line.asset_id"><span>{{ line.name }}<small>{{ line.owner }}</small></span><b>{{ budgetMoney(line.amount_cents) }}</b></p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="wt-card family-panel schedule">
        <header>
          <h2>{{ month === currentMonth() ? $t('upNext') : $t('scheduledItems') }}</h2>
          <RouterLink :to="target('/calendar')">{{ $t('calendar') }}<ArrowRight /></RouterLink>
        </header>
        <div v-if="shown.length" class="scheduled-rows">
          <ActionLink v-for="row in shown" :key="row.id" :to="row.to">
            <time :datetime="row.date">{{ formatDay(row.date) }}</time>
            <span :title="row.label">{{ row.label }}<small><PaymentMark :payment="row.payment" /><NoteMark :note="row.note" /> {{ row.detail }}</small></span>
            <b :class="{ receiving: row.kind === 'income' }">{{ signedMoney(row.kind === 'income' ? row.amount_cents : -row.amount_cents) }}</b>
          </ActionLink>
        </div>
        <p v-else-if="plan">{{ $t('noUpcomingPaymentsOnTheCalendar') }}</p>
      </section>
      <EnvelopeList v-if="!empty" :month="month" part="costs" :rows="costs" />
      <EnvelopeList :month="month" part="pockets" :rows="pockets" />
    </div>
  </PageShell>
</template>
