<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronRight, History, UserRound } from '@lucide/vue'
import { Line } from 'vue-chartjs'
import type { ChartData, ChartOptions } from 'chart.js'
import ChartDataTable from '../components/ChartDataTable.vue'
import { useTheme } from '../composables/useTheme'
import { getChartTokens, buildTooltipDefaults } from '../theme/tokens'
import type { Person, SummaryResponse } from '../types'
import { monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { formatMonth, formatSignedEur } from '../utils/format'
import { moneyTick, eurFmt } from '../utils/formatters'
import { balanceGroups, groupHistory, type Grouping, type Scope } from './balanceGroups'
import Glyph from './Glyph.vue'
import { areaPaint, trendStyle } from './plot'

const props = defineProps<{ wealth: SummaryResponse; income: SummaryResponse | null; people: Person[] }>()
const { theme, personColors } = useTheme()
const scopes = { all: 'All balances', asset: 'Assets', liability: 'Debts', 'cash-inflow': 'Income' }
const modes = { category: 'Categories', item: 'Items', person: 'People' }
const scope = ref<Scope>('all')
const mode = ref<Grouping>('category')
const selection = ref('')
const list = ref<HTMLElement>()
const isIncome = computed(() => scope.value === 'cash-inflow')
const summary = computed(() => isIncome.value ? props.income : props.wealth)
const groups = computed(() => summary.value ? balanceGroups(summary.value, props.people, scope.value, mode.value, personColors.value) : [])
const selected = computed(() => groups.value.find(row => row.id === selection.value) ?? groups.value[0])
const latest = computed(() => summary.value?.months.slice(-1)[0])
const previous = computed(() => summary.value?.months.slice(-2, -1)[0])
const trend = computed(() => groupHistory(summary.value?.months ?? [], selected.value?.series ?? []))
const rows = computed(() => trend.value.months.map((month, i) => {
  const value = trend.value.values[i]
  return [formatMonth(month, 'short'), value === null ? 'No entry' : eurFmt.format(value)]
}))

watch([mode, scope], () => {
  selection.value = ''
  list.value?.scrollTo(0, 0)
})

const chart = computed((): ChartData<'line'> => {
  const color = selected.value?.color ?? '#2054ca'
  return {
    labels: trend.value.months,
    datasets: [{
      label: selected.value?.name, data: trend.value.values, fill: 'start',
      borderColor: color, backgroundColor: areaPaint(color, '42'), pointBackgroundColor: color,
      ...trendStyle(trend.value.values, color),
    }],
  }
})
const options = computed((): ChartOptions<'line'> => {
  const t = getChartTokens(theme.value === 'dark')
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      datalabels: { display: false }, legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: { title: monthTooltipTitle, label: ctx => ' ' + eurFmt.format(ctx.parsed.y ?? 0) },
      },
    },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { ...monthTicks, color: t.tick, maxTicksLimit: 6 } },
      y: { grid: { color: t.grid }, border: { display: false }, ticks: { color: t.tick, maxTicksLimit: 4, callback: moneyTick } },
    },
  }
})
</script>

<template>
  <section class="wt-card balance-explorer" aria-label="Explore balances" data-testid="analytics-drilldown">
    <header>
      <div>
        <h2>Explore balances</h2>
        <p v-if="summary && latest">
          <template v-if="isIncome">Income from {{ formatMonth(summary.months[0], 'short') }} to {{ formatMonth(latest, 'short') }}</template>
          <template v-else>As of {{ formatMonth(latest, 'long') }}</template>
          · Excludes future entries
        </p>
      </div>
      <div role="group" aria-label="Group by" class="explorer-options">
        <button v-for="(label, key) of modes" :key="key" type="button" :aria-pressed="mode === key" @click="mode = key">{{ label }}</button>
      </div>
    </header>
    <div class="explorer-body">
      <div class="min-w-0">
        <div role="group" aria-label="Show balances for" class="explorer-filters">
          <button v-for="(label, key) of scopes" :key="key" type="button" :aria-pressed="scope === key" @click="scope = key">{{ label }}</button>
        </div>
        <div ref="list" class="explorer-list" role="group" :aria-label="modes[mode]">
          <button v-for="row of groups" :key="row.id" type="button" :aria-pressed="row.id === selected.id"
            :style="{ '--tint': row.color }" @click="selection = row.id">
            <span v-if="mode === 'person'" class="house-glyph"><UserRound aria-hidden="true" /></span>
            <Glyph v-else :icon="mode === 'item' ? row.items[0].asset_icon ?? row.items[0].category_icon : row.items[0].category_icon" :name="row.name" :type="isIncome ? 'income' : row.items[0].category_type === 'liability' ? 'liability' : 'asset'" :color="row.color" />
            <span class="explorer-caption">
              <span><strong>{{ row.name }}</strong><b>{{ eurFmt.format(row.total) }}</b></span>
              <small v-if="mode === 'item'">{{ row.items[0].person }} · {{ row.items[0].category_name }}</small>
              <span v-if="groups[0].total" class="balance-bar" aria-hidden="true">
                <i :style="{width: Math.abs(row.total / groups[0].total) * 100 + '%'}" />
              </span>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      <div v-if="selected" class="explorer-detail" data-testid="analytics-drilldown-detail">
        <div class="explorer-total" aria-live="polite">
          <h3>{{ selected.name }}</h3>
          <b>{{ eurFmt.format(selected.total) }}</b>
        </div>
        <div v-if="trend.months.length > 1" class="explorer-chart">
          <Line :aria-label="selected.name + (isIncome ? ' monthly income' : ' balance history')" :data="chart" :options="options" />
        </div>
        <ChartDataTable v-if="rows.length" :title="selected.name" :columns="['Month', isIncome ? 'Income' : 'Balance']" :rows="rows" />
        <div class="explorer-titles">
          <span>{{ selected.items.length }} {{ selected.items.length === 1 ? 'item' : 'items' }}</span>
          <span v-if="isIncome">Total in period</span>
          <span v-else-if="previous">Change since {{ formatMonth(previous, 'short') }}</span>
        </div>
        <RouterLink v-for="item of selected.items" :key="item.asset_id" class="explorer-item"
          :to="{path:'/data-points', query:{asset:item.asset_id}}" :title="'History for ' + item.asset_name">
          <i :style="{background: item.color}" />
          <span>
            <strong>{{ item.asset_name }}</strong>
            <small>{{ mode === 'person' ? item.category_name : item.person }}
              <template v-if="!isIncome && item.observation_month">
                · {{ item.observation_status === 'carried' ? 'Carried from' : 'Recorded' }} {{ formatMonth(item.observation_month, 'short') }}
              </template>
            </small>
          </span>
          <span class="text-right">
            <b>{{ eurFmt.format(item.value) }}</b>
            <small v-if="!isIncome && previous" :class="{gain: item.comparable && item.monthly_delta_abs > 0, loss: item.comparable && item.monthly_delta_abs < 0}">
              {{ item.comparable ? formatSignedEur(item.monthly_delta_abs) : 'No comparison' }}
            </small>
          </span>
          <History aria-hidden="true" />
        </RouterLink>
      </div>
      <p v-else class="explorer-empty">No recorded {{ scope === 'all' ? 'balances' : scopes[scope].toLowerCase() }} in this period.</p>
    </div>
  </section>
</template>

<style scoped src="./explorer.css"></style>
