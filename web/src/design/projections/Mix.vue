<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatMonth } from '../../utils/format'
import { pctFmt } from '../../utils/formatters'
import { amount, compact, difference, signed, total, type ForecastPath } from './model'
import Ring from '../Ring.vue'
import Spark from '../Spark.vue'

const props = defineProps<{ path: ForecastPath; title: string }>()
const plan = computed(() => props.path.plan)
const last = computed(() => plan.value.months.length - 1)
const selected = ref(last.value)
watch(last, n => { selected.value = n })
const current = computed(() => selected.value < 0)
const month = computed(() => current.value ? plan.value.asOf : plan.value.months[selected.value])
const rows = computed(() => plan.value.series.map(s => {
  const value = current.value ? s.current : s.projected[selected.value]
  const trend = current.value ? s.historical.slice(-13) : s.projected.slice(0, selected.value + 1)
  return { ...s, value, change: s.canBridge && !current.value ? difference(value, s.current) : null, trend }
}).filter(s => s.value !== null).sort((a,b) => Number(a.debt) - Number(b.debt) || Math.abs(b.value!) - Math.abs(a.value!)))
const assets = computed(() => total(rows.value.filter(s => !s.debt).map(s => s.value)))
const debt = computed(() => total(rows.value.filter(s => s.debt).map(s => s.value)))
const slices = computed(() => rows.value.filter(s => !s.debt).map(s => ({ label: s.name, value: s.value!, color: s.color })))
</script>

<template>
  <div class="fc-mix fc-split">
    <article class="fc-card fc-balance">
      <h2 class="fc-title">{{ $t('assetMixLabel') }} {{ formatMonth(month, 'short') }}</h2>
      <Ring :slices="slices" :width="13">
        <span class="fc-label">{{ $t('assets') }}</span>
        <strong class="fc-number">{{ compact(assets) }}</strong>
      </Ring>
      <div v-if="debt !== null" class="fc-row"><span class="fc-label">{{ $t('debt') }}</span><strong>{{ amount(debt) }}</strong></div>
      <div class="fc-row"><span class="fc-label">{{ title }}</span><strong>{{ amount(current ? plan.current : plan.values[selected]) }}</strong></div>
      <input v-model.number="selected" type="range" min="-1" :max="last" :aria-label="$t('assetMixMonth')" :aria-valuetext="formatMonth(month)" />
      <div class="fc-row"><button class="fc-link" @click="selected = -1">{{ $t('todayLabel') }}</button><button class="fc-link" @click="selected = last">{{ formatMonth(plan.months[last], 'short') }}</button></div>
    </article>
    <div v-if="rows.length" class="fc-tiles">
      <article v-for="s in rows" :key="s.id" class="fc-card fc-tile" :style="{ '--tint': s.color }">
        <h3 class="fc-title"><i class="fc-dot" />{{ s.name }}</h3>
        <strong class="fc-number">{{ amount(s.value) }}</strong>
        <div class="fc-label">
          <template v-if="s.debt">{{ $t('debt') }}</template>
          <template v-else-if="assets">{{ pctFmt.format(s.value! / assets) }} {{ $t('ofAssets') }}</template>
          <template v-if="s.change !== null"> · {{ signed(s.change) }} {{ $t('fromToday') }}</template>
        </div>
        <Spark v-if="s.trend.length > 1 && s.trend.every(v => v !== null)" :values="s.trend.filter(v => v !== null)" fade />
      </article>
    </div>
    <p v-else class="fc-card">{{ $t('noBalancesForThisMonth') }}</p>
  </div>
</template>

<style scoped>
.fc-mix { grid-template-columns: minmax(17rem, .45fr) minmax(0,1fr); align-items: start; }
.fc-balance { display: grid; gap: .85rem; --diameter: min(14rem, 100%); }
.fc-balance .house-ring { justify-self: center; }
.fc-balance .fc-row strong { font-weight: 650; }
.fc-tiles { display: grid; gap: var(--panel-gap); grid-template-columns: repeat(auto-fit,minmax(min(100%,16rem),1fr)); }
.fc-tile { background: linear-gradient(140deg, color-mix(in srgb, var(--tint) 8%, var(--wt-surface)), var(--wt-surface)); display: flex; flex-direction: column; gap: .42rem; }
.fc-tile .fc-title { font-size: .96rem; font-weight: 600; }
.fc-tile .house-spark { width: min(100%, 12rem); height: auto; margin: auto auto 0; color: var(--tint); }
@media (max-width: 930px) and (min-width: 621px) {
  .fc-balance { grid-template-columns: 35% 1fr; align-items: center; }
  .fc-balance .house-ring { grid-column: 1; grid-row: 1 / span 6; }
  .fc-balance .fc-title { grid-column: 2; }
}
@media (max-width: 620px) {
  .fc-balance { --diameter: 10.5rem; gap: .55rem; }
  .fc-tiles { grid-template-columns: repeat(auto-fit,minmax(min(100%, 10rem),1fr)); }
  .fc-tile .fc-number { font-size: 1.05rem; }
}
</style>
