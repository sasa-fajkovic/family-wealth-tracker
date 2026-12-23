<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatMonth } from '../../utils/format'
import { amount, compact, milestones, signed, yearlyChanges, type ForecastPath, type ChartStyle } from './model'
import ForecastChart from './ForecastChart.vue'
import ChangeGroups from '../ChangeGroups.vue'

const props = defineProps<{ path: ForecastPath; title: string; mode: ChartStyle }>()
const plan = computed(() => props.path.plan)
const years = computed(() => milestones(plan.value))
const selected = ref(0)
watch(() => years.value.length, count => { selected.value = Math.min(selected.value, count - 1) })
const year = computed(() => years.value[selected.value])
const start = computed(() => selected.value * 12)
const changes = computed(() => yearlyChanges(plan.value, start.value))
const largest = computed(() => Math.max(1, ...years.value.map(y => Math.abs(y.value ?? 0))))
const lines = computed(() => [{ name: props.title, color: props.path.color, values: plan.value.values.slice(start.value, start.value + 12) }])
</script>

<template>
  <div class="fc-split fc-year">
    <aside class="fc-card fc-years">
      <h2 class="fc-title">{{ $t('yearByYear') }}</h2>
      <div class="fc-ladder" role="group" :aria-label="$t('selectAProjectedYear')">
        <button v-for="(y,i) in years" :key="y.month" :aria-pressed="selected === i" @click="selected = i">
          <span>{{ !y.month.endsWith('-12') ? formatMonth(y.month,'short') : y.month.slice(0,4) }}</span>
          <i><b :style="{ width: Math.abs(y.value ?? 0) / largest * 100 + '%', background: (y.value ?? 0) < 0 ? 'var(--chart-out)' : path.color }" /></i>
          <strong>{{ compact(y.value) }}</strong>
        </button>
      </div>
    </aside>
    <div class="fc-stack">
      <article class="fc-card">
        <div class="fc-row">
          <div>
            <div class="fc-label">{{ title }} · {{ formatMonth(year.month) }}</div>
            <h2 class="fc-large">{{ amount(year.value) }}</h2>
            <p v-if="path.rates" class="fc-label">{{ path.rates }}</p>
          </div>
          <span v-if="year.change !== null" class="fc-gain" :class="{ 'fc-loss': year.change < 0 }">{{ signed(year.change) }} {{ $t('in12Months') }}</span>
        </div>
        <ForecastChart :key="year.month + path.id" :months="plan.months.slice(start, start + 12)" :lines="lines" :mode="mode" :label="title + ' ' + $t('byMonth')" />
      </article>
      <article class="fc-card fc-changes">
        <h2 class="fc-title">{{ $t('projectedChanges') }} {{ formatMonth(plan.months[start], 'short') }} – {{ formatMonth(year.month, 'short') }}</h2>
        <ChangeGroups :groups="changes" />
      </article>
    </div>
  </div>
</template>

<style scoped>
.fc-year { --forecast-height: clamp(10rem, 19vh, 14rem); grid-template-columns: minmax(17rem, .45fr) minmax(0,1fr); align-items: start; }
.fc-ladder { display: grid; gap: .28rem; max-height: min(36rem, 65dvh); overflow: auto; padding: .25rem; }
.fc-years h2, .fc-card > .fc-title { margin-bottom: .85rem; }
.fc-changes { container-type: inline-size; }
.fc-years button { width: 100%; padding: .7rem .58rem; border-radius: .7rem; font-size: .83rem; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: .75rem; }
.fc-years button:hover { background: var(--wt-hover); }
.fc-years button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); }
.fc-years i, .fc-years b { display: block; border-radius: 1rem; height: .55rem; background: var(--wt-bg); }
.fc-years b { animation: fc-grow .55s ease-out; transform-origin: left; }
.fc-years strong { font-weight: 650; min-width: 4.3rem; text-align: right; }
@media (max-width: 930px) {
  .fc-year.fc-split { grid-template-columns: 1fr; }
  .fc-years { padding: .6rem; }
  .fc-years .fc-title, .fc-years button i { display: none; }
  .fc-ladder { display: flex; }
  .fc-years button { display: flex; flex-direction: column; flex: none; width: auto; gap: .15rem; }
  .fc-years strong { min-width: auto; }
}
</style>
