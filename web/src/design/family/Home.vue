<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, ArrowUpRight, Banknote, Copy, CalendarDays, Plus, TrendingDown, TrendingUp } from '@lucide/vue'
import PageShell from '../../components/ui/PageShell.vue'
import MonthPicker from '../../components/ui/MonthPicker.vue'
import PlanOrigin from '../../components/budget/PlanOrigin.vue'
import { budgetMoney, currentMonth } from '../../utils/budget'
import { formatDay, formatEur, formatMonth, formatSignedEur } from '../../utils/format'
import { useHousehold } from '../useHousehold'
import { allocationLabel } from '../flow'
import Ring from '../Ring.vue'
import Trend from '../Trend.vue'
import Season from './Season.vue'
import EnvelopeList from './EnvelopeList.vue'
import './home.css'

const { month, selectMonth, summary, plan, history, points, wealth, change, coverage, period, payments,
  income, costs, aside, left, slices, categories, errors, refresh } = useHousehold(false)
const router = useRouter()
const empty = computed(() => !!plan.value && !plan.value.occurrences.length && !plan.value.pockets.length)
const previous = computed(() => [...history.value].reverse().find(p => p.has_plan && p.month < month.value)?.month)
const target = (path: string, query: Record<string,string> = {}) => ({ path, query: { month: month.value, ...query } })
const targets = computed(() => (plan.value?.pockets ?? [])
  .map(p => ({ label: p.name, id: p.id, amount: p.target_cents }))
  .sort((a,b) => b.amount - a.amount))
const percent = computed(() => allocationLabel(income.value, costs.value + aside.value))
const figures = computed(() => [
  { label: 'Income', cents: income.value, color: 'var(--chart-in)', focus: 'income' },
  { label: 'Costs', cents: costs.value, color: 'var(--chart-out)', focus: 'costs' },
  { label: 'Pockets', cents: aside.value, color: 'var(--chart-fund)', focus: 'pockets' },
  { label: left.value < 0 ? 'Over budget' : 'Left to allocate', cents: Math.abs(left.value), color: slices.value[2].color, focus: 'all' },
])
const recent = computed(() => points.value.slice(-12))
const shown = computed(() => payments.value.slice(0, 4))
</script>

<template>
  <PageShell class="family-home">
    <header class="family-welcome">
      <h1 class="wt-page-title">Your month</h1>
      <Season />
      <MonthPicker :month="month" label="Plan month" @select="selectMonth" />
    </header>
    <p v-if="errors.length" role="alert">{{ errors.join(' ') }} <button class="family-text-link" @click="refresh">Try again</button></p>
    <div class="family-grid" :class="{ 'no-plan': empty }">
      <section class="wt-card family-panel overview" :aria-busy="!plan && !errors.length">
        <header>
          <h2>{{ empty ? 'Start a budget' : 'Money in & out' }}</h2>
          <PlanOrigin v-if="plan?.origin" :key="month" :origin="plan.origin" />
          <RouterLink :to="target('/budget')">Open budget<ArrowRight /></RouterLink>
        </header>
        <div v-if="empty" class="fresh-month">
          <h3>{{ formatMonth(month) }}</h3>
          <p>{{ previous ? 'Choose what to carry over or start with a new income.' : 'Add income first, then plan costs and pockets.' }}</p>
          <div>
            <RouterLink v-if="previous" class="begin" :to="target('/budget', { copy: previous })">
              <Copy />Copy from {{ formatMonth(previous, 'short') }}
            </RouterLink>
            <RouterLink class="family-text-link" :to="target('/budget', { add: 'income' })"><Plus />Add income</RouterLink>
          </div>
        </div>
        <div v-else class="money-summary">
          <Ring :key="month" :slices="slices" :width="13">
            <strong :class="{ warning: left < 0 }">{{ percent }}</strong>
            <span>{{ plan && income <= 0 ? 'No income' : 'Allocated' }}</span>
          </Ring>
          <div class="money-lines">
            <RouterLink v-for="line in (figures)" :key="line.focus"
              :style="{ '--color': line.color }" :class="{ warning: line.focus === 'all' && left < 0 }"
              :to="target('/budget', { focus: line.focus })">
              <span><Banknote v-if="line.focus === 'income'" aria-hidden="true" />{{ line.label }}</span>
              <b>{{ plan ? budgetMoney(line.cents) : '—' }}</b>
            </RouterLink>
          </div>
        </div>
      </section>

      <section class="wt-card family-panel worth">
        <header>
          <h2>Net worth</h2>
          <RouterLink :to="target('/analytics')">Insights<ArrowUpRight /></RouterLink>
        </header>
        <strong class="worth-amount" data-testid="home-net-worth">{{ wealth == null ? '—' : formatEur(wealth) }}</strong>
        <div class="worth-change">
          <span v-if="change === 0">No change</span>
          <b v-else-if="change != null" :class="{ warning: change < 0 }">
            <component :is="change < 0 ? TrendingDown : TrendingUp" />{{ formatSignedEur(change) }}
          </b>
          <span v-if="summary">{{ change != null ? 'in ' : 'As of ' }}{{ formatMonth(period) }}</span>
          <RouterLink v-if="coverage && coverage.observed < coverage.total" class="missing-balances"
            :to="target('/monthly-update', { month: period, missing: '1' })">
            {{ coverage.observed }} of {{ coverage.total }} recorded · Enter missing
          </RouterLink>
        </div>
        <Trend v-if="recent.length" :points="recent" @open="router.push({path:'/monthly-update',query:{month:$event}})" />
        <RouterLink v-else-if="summary && !coverage?.total" class="family-text-link" :to="target('/monthly-update', { month: period })"><Plus />Enter balances</RouterLink>
      </section>

      <section class="wt-card family-panel schedule">
        <header>
          <h2>{{ month === currentMonth() ? 'Up next' : 'Scheduled items' }}</h2>
          <RouterLink :to="target('/calendar')"><CalendarDays /> Calendar</RouterLink>
        </header>
        <div v-if="shown.length" class="scheduled-rows">
          <RouterLink v-for="row in shown" :key="row.id" :to="target('/budget', { month: row.month, item: row.id })">
            <time :datetime="row.date!">{{ formatDay(row.date!) }}</time>
            <span :title="row.label">{{ row.label }}<small>{{ row.category }}{{ row.confidence === 'estimated' ? ' · Estimated' : '' }}</small></span>
            <b :class="{ receiving: row.bucket === 'income' }">{{ row.bucket === 'income' ? '+' : '−' }}{{ budgetMoney(row.amount_cents) }}</b>
          </RouterLink>
        </div>
        <p v-else-if="plan">No upcoming payments on the calendar.</p>
      </section>
      <template v-if="!empty">
        <EnvelopeList :month="month" focus="costs" :rows="categories" />
        <EnvelopeList :month="month" focus="pockets" :rows="targets" />
      </template>
    </div>
  </PageShell>
</template>
