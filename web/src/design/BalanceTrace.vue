<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, watch } from 'vue'
import { formatEur, formatMonth, formatMonthRange } from '../utils/format'
import Spark from './Spark.vue'

const props = defineProps<{ name: string; months: string[]; values: (number | null)[]; span?: { months: string[]; values: (number | null)[] }; color?: string }>()
const active = ref(false)
const index = ref(0)
const trace = computed(() => props.span ?? props)
const available = computed(() => trace.value.values.some(value => value !== null))
const month = computed(() => formatMonth(trace.value.months[index.value], 'short'))
const amount = computed(() => trace.value.values[index.value] === null ? tr('noEntry') : formatEur(trace.value.values[index.value]))
const period = computed(() => props.span && formatMonthRange(props.span.months[0], props.span.months[props.span.months.length - 1]))

watch(() => trace.value.months, months => {
  index.value = Math.max(0, months.length - 1)
  active.value = false
}, { immediate: true })

function inspect(event: PointerEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const fraction = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width))
  index.value = Math.round(fraction * (trace.value.values.length - 1))
  active.value = true
}
</script>

<template>
  <div class="balance-trace" :style="{ '--spark-color': color }">
    <template v-if="available">
      <Spark :values="trace.values" :marker="active ? index : undefined" fade />
      <input v-model.number="index" type="range" min="0" :max="trace.values.length - 1"
        :aria-label="$t(span ? 'recordedBalancesFor' : 'recentBalancesFor') + ' ' + name" :aria-valuetext="month + ', ' + amount"
        @pointermove="inspect" @pointerdown="inspect" @pointerleave="active = false"
        @focus="active = true" @blur="active = false" @input="active = true" @keydown.esc="active = false" />
      <div v-if="active" aria-hidden="true" class="trace-amount">
        <small>{{ month }}</small>
        <b>{{ amount }}</b>
      </div>
    </template>
    <span v-else :aria-label="$t('noRecentEntries')">—</span>
  </div>
  <small v-if="period" class="trace-period">{{ period }}</small>
</template>

<style scoped>
.balance-trace { position: relative; display: grid; align-items: center; justify-items: center; color: var(--wt-text-muted); min-width: 0; min-height: 2.4rem; border-radius: var(--wt-radius); }
.balance-trace .house-spark { max-width: 7rem; width: 100%; color: var(--spark-color,var(--wt-accent)); }
.p-dark .balance-trace .house-spark { color: color-mix(in srgb,var(--spark-color,var(--wt-accent)) 75%,white); }
.balance-trace input { cursor: crosshair; position: absolute; inset: 0; margin: 0; width: 100%; height: 100%; opacity: 0; }
.balance-trace:has(input:focus-visible) { outline: 2px solid var(--wt-accent); outline-offset: 2px; }
.trace-amount { pointer-events: none; position: absolute; bottom: calc(100% + .35rem); z-index: 3; display: grid; text-align: center; padding: .5rem .85rem; gap: .1rem; border: 1px solid var(--wt-surface-border); background: var(--wt-surface); color: var(--wt-text); border-radius: var(--wt-radius); box-shadow: var(--wt-shadow,0 6px 24px #1026531c); white-space: nowrap; font-size: .85rem; }
.trace-amount small { color: var(--wt-text-muted); font-size: .75rem; }
.trace-period { display: flex; justify-content: flex-end; margin-top: .25rem; white-space: nowrap; }
</style>
