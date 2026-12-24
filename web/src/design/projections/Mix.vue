<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { tr } from '../../i18n'
import { formatMonth, formatMonthRange } from '../../utils/format'
import { pctFmt } from '../../utils/formatters'
import { owed } from '../../utils/debts'
import { amount, compact, difference, signed, total, type Amount, type ForecastPath } from './model'
import Ring from '../Ring.vue'
import Spark from '../Spark.vue'

const props = defineProps<{ path: ForecastPath; title: string }>()
const plan = computed(() => props.path.plan)
const last = computed(() => plan.value.months.length - 1)
const selected = ref(last.value)
watch(last, n => { selected.value = n })
const current = computed(() => selected.value < 0)
const month = computed(() => current.value ? plan.value.asOf : plan.value.months[selected.value])
const period = computed(() => formatMonthRange(plan.value.asOf, plan.value.months[last.value]))
const at = (row: { current: Amount; projected: Amount[] }) => current.value ? row.current : row.projected[selected.value]
const rows = computed(() => plan.value.series.map(s => {
  const shown = (value: Amount) => s.debt ? owed(value) : value
  const value = at(s)
  return {
    ...s, value,
    amount: amount(shown(value)),
    change: s.canBridge && !current.value ? difference(shown(value), shown(s.current)) : null,
    trend: [s.canBridge ? s.current : null, ...s.projected].map(shown),
    items: s.items.map(item => ({ ...item, amount: amount(shown(at(item))) })),
  }
}))
const assets = computed(() => total(rows.value.filter(s => !s.debt).map(s => s.value)))
const debt = computed(() => total(rows.value.filter(s => s.debt).map(s => s.value)))
const slices = computed(() => rows.value.filter(s => !s.debt).map(s => ({ label: s.name, value: s.value ?? 0, color: s.color })))
function changeText({ debt, change }: { debt: boolean; change: Amount }) {
  if (change === null) return ''
  return debt && change < 0 ? tr('paidOffAmount', { amount: amount(-change) }) : signed(change) + ' ' + tr('fromToday')
}
</script>

<template>
  <div class="fc-mix fc-split">
    <article class="fc-card fc-balance">
      <h2 class="fc-title">{{ $t('assetMixLabel') }} {{ formatMonth(month, 'short') }}</h2>
      <Ring :slices="slices" :width="13">
        <span class="fc-label">{{ $t('assets') }}</span>
        <strong class="fc-number">{{ compact(assets) }}</strong>
      </Ring>
      <div v-if="debt !== null" class="fc-row"><span class="fc-label">{{ $t('debt') }}</span><strong>{{ amount(owed(debt)) }}</strong></div>
      <div class="fc-row"><span class="fc-label">{{ title }}</span><strong>{{ amount(current ? plan.current : plan.values[selected]) }}</strong></div>
      <input v-model.number="selected" type="range" min="-1" :max="last" :aria-label="$t('assetMixMonth')" :aria-valuetext="formatMonth(month)" />
      <div class="fc-row"><button class="fc-link" @click="selected = -1">{{ $t('todayLabel') }}</button><button class="fc-link" @click="selected = last">{{ formatMonth(plan.months[last], 'short') }}</button></div>
    </article>
    <div class="fc-tiles">
      <details v-for="s in rows" :key="s.id" class="fc-card fc-tile" :style="{ '--tint': s.color }">
        <summary>
          <h3 class="fc-title"><i class="fc-dot" />{{ s.name }}<ChevronRight aria-hidden="true" /></h3>
          <strong class="fc-number">{{ s.amount }}</strong>
          <span class="fc-label">
            <span v-if="s.debt">{{ $t('debt') }}</span>
            <span v-else-if="assets && s.value !== null">{{ pctFmt.format(s.value / assets) }} {{ $t('ofAssets') }}</span>
            <span>{{ changeText(s) }}</span>
          </span>
          <Spark :values="s.trend" :dashed="selected + 1" fade />
          <small>{{ period }}</small>
        </summary>
        <RouterLink v-for="item in s.items" :key="item.id" :to="{ path: '/data-points', query: { asset: item.id } }">
          <span><b>{{ item.name }}</b><small>{{ item.growth }}</small></span>
          <strong>{{ item.amount }}</strong>
        </RouterLink>
      </details>
    </div>
  </div>
</template>

<style scoped>
.fc-mix { grid-template-columns: minmax(17rem, .45fr) minmax(0,1fr); align-items: start; }
.fc-balance { display: grid; gap: .85rem; --diameter: min(14rem, 100%); }
.fc-balance .house-ring { justify-self: center; }
.fc-balance .fc-row strong { font-weight: 650; }
.fc-tiles { display: grid; gap: var(--panel-gap); grid-template-columns: repeat(auto-fit,minmax(min(100%,16rem),1fr)); align-items: start; }
.fc-tile { background: linear-gradient(140deg, color-mix(in srgb, var(--tint) 8%, var(--wt-surface)), var(--wt-surface)); padding: 0; overflow: hidden; container-type: inline-size; }
.fc-tile summary { display: grid; gap: .42rem; padding: var(--panel-pad); cursor: pointer; list-style: none; }
.fc-tile summary::-webkit-details-marker { display: none; }
.fc-tile summary:hover, .fc-tile a:hover { background: var(--wt-hover); }
.fc-tile .fc-title { font-size: .96rem; font-weight: 600; }
.fc-tile .fc-title svg { width: 1rem; height: 1rem; margin-left: auto; flex: none; color: var(--wt-text-muted); }
.fc-tile[open] .fc-title svg { transform: rotate(90deg); }
.fc-tile .fc-label { display: grid; align-content: start; gap: 0; min-height: 2lh; }
.fc-tile .house-spark { width: 100%; max-width: none; height: auto; margin-top: .2rem; color: var(--tint); }
.fc-tile :deep(polyline) { vector-effect: non-scaling-stroke; }
.fc-tile small { color: var(--wt-text-muted); font-size: .75rem; font-weight: 400; }
.fc-tile a { display: flex; align-items: center; justify-content: space-between; gap: .75rem; padding: .65rem var(--panel-pad); border-top: 1px solid var(--wt-surface-border); font-size: .84rem; }
.fc-tile a span { min-width: 0; }
.fc-tile a b { font-weight: 500; }
.fc-tile a small { display: block; }
.fc-tile a strong { font-weight: 600; flex: none; }
.fc-tile :is(summary, a):focus-visible { outline-offset: -3px; border-radius: var(--card-radius); }
@media (max-width: 930px) {
  .fc-mix { grid-template-columns: minmax(0,1fr); }
}
@media (max-width: 930px) and (min-width: 621px) {
  .fc-balance { grid-template-columns: 35% 1fr; align-items: center; }
  .fc-balance .house-ring { grid-column: 1; grid-row: 1 / span 6; }
  .fc-balance .fc-title { grid-column: 2; }
}
@media (max-width: 620px) {
  .fc-balance { --diameter: 10.5rem; gap: .55rem; }
  .fc-tiles { grid-template-columns: repeat(auto-fit,minmax(min(100%, 10rem),1fr)); }
  .fc-tile .fc-number { font-size: 1.05rem; }
  .fc-tile .fc-label { min-height: 3lh; }
}
@container (max-width: 13rem) {
  .fc-tile a { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: baseline; gap: .1rem .4rem; }
  .fc-tile a > span { display: contents; }
  .fc-tile a b { grid-column: 1 / -1; }
}
</style>
