<script setup lang="ts">
import { tr } from '../../i18n'
import ActionLink from '../../components/ui/ActionLink.vue'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeftRight, ArrowRight, ArrowUpRight, Copy, CalendarDays, Plus, TrendingDown, TrendingUp } from '@lucide/vue'
import PageShell from '../../components/ui/PageShell.vue'
import MonthPicker from '../../components/ui/MonthPicker.vue'
import SpentLine from '../../components/budget/SpentLine.vue'
import { budgetMoney, currentMonth, signedMoney } from '../../utils/budget'
import { formatDay, formatEur, formatMonth, formatSignedEur } from '../../utils/format'
import { useHousehold } from '../useHousehold'
import { allocationLabel } from '../flow'
import { planParts } from '../plan'
import { pocketColors } from '../planColors'
import PlanIcon from '../PlanIcon.vue'
import Ring from '../Ring.vue'
import Trend from '../Trend.vue'
import Season from './Season.vue'
import EnvelopeList from './EnvelopeList.vue'
import './home.css'

const { month, selectMonth, summary, plan, points, wealth, change, coverage, period, payments, categories, errors, refresh } = useHousehold()
const router = useRouter()
const empty = computed(() => !!plan.value && !plan.value.filled && !plan.value.income.length)
const target = (path: string, query: Record<string,string> = {}) => ({ path, query: { month: month.value, ...query } })
const totals = computed(() => plan.value?.totals)
const left = computed(() => totals.value?.left_cents ?? 0)
const moved = computed(() => totals.value ? totals.value.moved_in_cents - totals.value.moved_out_cents : 0)
const available = computed(() => totals.value ? totals.value.income_cents + totals.value.moved_in_cents : 0)
const slices = computed(() => [
  { label: tr('costs'), value: totals.value?.costs_cents ?? 0, color: 'var(--chart-out)' },
  { label: tr('pockets'), value: totals.value?.pockets_cents ?? 0, color: 'var(--chart-fund)' },
  { label: tr('wealth'), value: totals.value?.wealth_cents ?? 0, color: 'var(--chart-blue)' },
  { label: tr('otherMoney'), value: totals.value?.moved_out_cents ?? 0, color: 'var(--chart-gold)' },
  { label: tr('leftToAllocate'), value: left.value, color: 'var(--wt-surface-border)' },
])
const costs = computed(() => categories.value.map(row => ({ id: row.category_id, label: row.category, amount: row.amount_cents, color: row.color, icon: row.icon })))
const pockets = computed(() => {
  const rows = plan.value?.pockets.filter(row => !row.archived) ?? []
  const color = pocketColors(rows)
  return rows.map(row => ({ id: row.id, label: row.name, amount: row.balance_cents, color: color(row), icon: row.icon, iconColor: row.icon_color }))
})
const recent = computed(() => points.value.slice(-12))
const shown = computed(() => payments.value.slice(0, 4).map(row => {
  const month = row.date.slice(0, 7)
  return { ...row, to: plan.value?.filled_months.includes(month) ? target('/budget', { month, item: row.id }) : target('/calendar', { month }) }
}))
</script>

<template>
  <PageShell class="family-home">
    <header class="family-welcome">
      <h1 class="wt-page-title">{{ $t('yourMonth') }}</h1>
      <Season />
      <MonthPicker :month="month" :label="$t('planMonth')" @select="selectMonth" />
    </header>
    <p v-if="errors.length" role="alert">{{ errors.join(' ') }} <button class="family-text-link" @click="refresh">{{ $t('tryAgain') }}</button></p>
    <div class="family-grid" :class="{ 'no-plan': empty }">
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
          <Ring :key="month" :slices="slices" :width="13">
            <strong :class="{ warning: left < 0 }">{{ allocationLabel(available, available - left) }}</strong>
            <span>{{ plan && available <= 0 ? $t('noIncome') : $t('allocatedLabel') }}</span>
          </Ring>
          <div class="money-lines">
            <RouterLink v-for="part in planParts" :key="part" :to="target('/budget', { focus: part })">
              <span><PlanIcon :part="part" />{{ $t(part) }}</span>
              <b>{{ totals ? budgetMoney(totals[`${part}_cents`]) : '—' }}</b>
            </RouterLink>
            <RouterLink v-if="moved" :to="target('/ledger')">
              <span><ArrowLeftRight class="plan-icon" aria-hidden="true" />{{ $t('otherMoney') }}</span>
              <b>{{ signedMoney(moved) }}</b>
            </RouterLink>
            <RouterLink class="money-left" :class="{ warning: left < 0 }" :to="target('/budget')">
              <span><PlanIcon part="left" />{{ left < 0 ? $t('tooMuchAllocated') : $t('leftToAllocate') }}</span>
              <b>{{ totals ? budgetMoney(left) : '—' }}</b>
            </RouterLink>
            <SpentLine v-if="plan" :data="plan" />
          </div>
        </div>
      </section>

      <section class="wt-card family-panel worth">
        <header>
          <h2>{{ $t('netWorthLabel') }}</h2>
          <RouterLink :to="target('/analytics')">{{ $t('wealth') }}<ArrowUpRight /></RouterLink>
        </header>
        <strong class="worth-amount" data-testid="home-net-worth">{{ wealth == null ? '—' : formatEur(wealth) }}</strong>
        <div class="worth-change">
          <span v-if="change === 0">{{ $t('noChange') }}</span>
          <b v-else-if="change != null" :class="{ warning: change < 0 }">
            <component :is="change < 0 ? TrendingDown : TrendingUp" />{{ formatSignedEur(change) }}
          </b>
          <span v-if="summary">{{ $t(change != null ? 'in' : 'asOf') }} {{ formatMonth(period) }}</span>
          <RouterLink v-if="coverage && coverage.observed < coverage.total" class="missing-balances"
            :to="target('/monthly-update', { month: period, missing: '1' })">
            {{ coverage.observed }} {{ $t('of') }} {{ coverage.total }} {{ $t('recordedEnterMissing') }}
          </RouterLink>
        </div>
        <Trend v-if="recent.length" :points="recent" @open="router.push({path:'/monthly-update',query:{month:$event}})" />
        <RouterLink v-else-if="summary && !coverage?.total" class="family-text-link" :to="target('/monthly-update', { month: period })"><Plus />{{ $t('enterBalances') }}</RouterLink>
      </section>

      <section class="wt-card family-panel schedule">
        <header>
          <h2>{{ month === currentMonth() ? $t('upNext') : $t('scheduledItems') }}</h2>
          <RouterLink :to="target('/calendar')"><CalendarDays /> {{ $t('calendar') }}</RouterLink>
        </header>
        <div v-if="shown.length" class="scheduled-rows">
          <ActionLink v-for="row in shown" :key="row.id" :to="row.to">
            <time :datetime="row.date">{{ formatDay(row.date) }}</time>
            <span :title="row.label">{{ row.label }}<small>{{ row.detail }}</small></span>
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
