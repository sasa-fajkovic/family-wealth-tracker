<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, watch } from 'vue'
import { formatEur, formatMonth, formatMonthRange } from '../utils/format'
import Spark from './Spark.vue'
import { balanceTrace, type TraceInput } from './trace'

const props = defineProps<TraceInput & { name: string; color?: string }>()
const active = ref(false)
const index = ref(0)
const trace = computed(() => balanceTrace(props))
const period = computed(() => trace.value && formatMonthRange(trace.value.months[0], trace.value.months[trace.value.months.length - 1]))
const reading = computed(() => {
  const { months, values, now, last } = trace.value!
  const month = formatMonth(months[index.value], 'short')
  const value = values[index.value]
  return { month: index.value > now ? tr('expectedInMonth', { month }) : month, amount: value === null || (index.value > last && index.value <= now) ? tr('noEntry') : formatEur(value) }
})

watch([period, () => trace.value?.now], () => {
  index.value = trace.value?.now ?? 0
  active.value = false
}, { immediate: true })

function move(event: Event) {
  index.value = Number((event.target as HTMLInputElement).value)
  active.value = true
}
function inspect(event: PointerEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const fraction = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width))
  index.value = Math.round(fraction * (trace.value!.values.length - 1))
  active.value = true
}
</script>

<template>
  <div class="balance-trace" :style="{ '--spark-color': color }">
    <template v-if="trace">
      <div class="trace-plot">
        <Spark :values="trace.values" :marker="active ? index : undefined" :join="!income"
          :dashed="trace.now < trace.values.length - 1 ? trace.now : undefined" />
        <input type="range" min="0" :max="trace.values.length - 1" :value="index"
          :aria-label="$t('recordedBalancesFor') + ' ' + name" :aria-valuetext="reading.month + ', ' + reading.amount"
          @pointermove="inspect" @pointerdown="inspect" @pointerleave="active = false"
          @focus="active = true" @blur="active = false" @input="move" @keydown.esc="active = false" />
        <div v-if="active" aria-hidden="true" class="trace-amount">
          <small>{{ reading.month }}</small>
          <b>{{ reading.amount }}</b>
        </div>
      </div>
      <small class="trace-period">{{ period }}</small>
    </template>
    <span v-else role="img" :aria-label="$t('noEntriesYet')">—</span>
  </div>
</template>

<style scoped>
.balance-trace { display: grid; grid-template-columns: minmax(0,1fr); gap: .2rem; align-content: center; justify-items: end; min-width: 0; color: var(--wt-text-muted); }
.trace-plot { position: relative; display: grid; align-items: center; justify-items: center; width: 100%; max-width: 7.7rem; min-height: 2.4rem; border-radius: var(--wt-radius); }
.trace-plot .house-spark { max-width: none; color: var(--spark-color,var(--wt-accent)); }
.p-dark .trace-plot .house-spark { color: color-mix(in srgb,var(--spark-color,var(--wt-accent)) 75%,white); }
.trace-plot input { cursor: crosshair; position: absolute; inset: 0; margin: 0; width: 100%; height: 100%; opacity: 0; }
.trace-plot:has(input:focus-visible) { outline: 2px solid var(--wt-accent); outline-offset: 2px; }
.trace-amount { pointer-events: none; position: absolute; bottom: calc(100% + .35rem); z-index: 3; display: grid; text-align: center; padding: .5rem .85rem; gap: .1rem; border: 1px solid var(--wt-surface-border); background: var(--wt-surface); color: var(--wt-text); border-radius: var(--wt-radius); box-shadow: var(--wt-shadow,0 6px 24px #1026531c); white-space: nowrap; font-size: .85rem; }
.trace-amount small { color: var(--wt-text-muted); font-size: .75rem; }
.trace-period { font-size: .73rem; line-height: 1.3; white-space: nowrap; }
</style>
