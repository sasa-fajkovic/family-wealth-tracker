<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { budgetMoney } from '../../utils/budget'
import { allocationLabel, type Flow } from '../flow'
import Ring from '../Ring.vue'

const props = defineProps<{
  sources: Flow[]
  destinations: Flow[]
  total: number
  left: number
  incomplete: boolean
}>()
const emit = defineEmits<{ select: [item: Flow] }>()
const active = ref<string>()
const income = computed(() => props.total + Math.min(props.left, 0))
const allocated = computed(() => allocationLabel(income.value, income.value - props.left))
const height = computed(() => Math.max(4, props.sources.length, props.destinations.length) * 40)
const flows = computed(() => height.value <= 320 && props.total > 0 && !props.incomplete)
const sides = computed(() => [props.sources, props.destinations])
const slices = computed(() => props.destinations.map(item =>
  item.target === 'all' ? { ...item, color: 'var(--wt-surface-border)' } : item))
const hovered = computed(() => props.destinations.find(r => r.id === active.value))
function follow(id: string) {
  const target = props.destinations.find(r => r.id === id)
  if (target) emit('select', target)
}
function ribbon(from: number, to: number, startWidth: number, endWidth: number) {
  const a = from - startWidth / 2
  const b = to - endWidth / 2
  const c = b + endWidth
  const d = a + startWidth
  return `M0 ${a} C80 ${a} 94 ${b} 180 ${b} V${c} C94 ${c} 80 ${d} 0 ${d}Z`
}
function branches(rows: Flow[], side: number) {
  const mid = height.value / 2
  const gap = 2
  let cursor = mid - (52 + gap * (rows.filter(r => r.value).length - 1)) / 2
  return rows.map((row, i) => {
    const thickness = props.total ? row.value / props.total * 52 : 0
    const outer = mid + (i + .5 - rows.length / 2) * 40
    const inner = cursor + thickness / 2
    if (thickness) cursor += thickness + gap
    const reach = Math.min(30, thickness)
    const path = side ? ribbon(inner, outer, thickness, reach) : ribbon(outer, inner, reach, thickness)
    return { ...row, path }
  }).filter(r => r.value > 0)
}
const strands = computed(() => sides.value.map(branches))
</script>

<template>
  <div class="distribution" :class="{ flows }" :style="{ '--span': height / 16 + 'rem' }">
    <p v-if="incomplete" role="status">{{ $t('checkTheHighlightedAmountsToSeeTheBreakdown') }}</p>
    <template v-else>
      <section v-for="(rows, side) in sides" :key="side" :class="side ? 'outgoing' : 'incoming'" :aria-label="side ? $t('costsAndPockets') : $t('incomeSources')">
        <h3>{{ side ? $t('expensesPockets') : $t('incomeSources') }} <span v-if="side && income" :class="{ warning: left < 0 }">{{ allocated }} {{ $t('allocated') }}</span></h3>
        <div class="parts" aria-hidden="true">
          <i v-for="row in rows" :key="row.id" :class="{ faint: active && active !== row.id }"
            :style="{ background: row.color, flexGrow: row.value }" @pointerenter="active = row.id" @pointerleave="active = undefined" />
        </div>
        <div class="rows">
          <p v-if="!rows.length">{{ $t('noIncomeYet') }}</p>
          <button v-for="row in rows" :key="row.id" type="button" class="flow-row" :title="row.label"
            :class="{ selected: active === row.id, warning: row.id === 'gap' }" :style="{ '--color': row.color }"
            @focus="active = row.id" @blur="active = undefined" @pointerenter="active = row.id" @pointerleave="active = undefined"
            @click="emit('select', row)">
            <i aria-hidden="true" /><span>{{ row.label }}</span><b>{{ budgetMoney(row.value) }}</b>
          </button>
        </div>
      </section>
      <div v-if="flows" class="bridge">
        <svg v-for="(paths, side) in strands" :key="side" :viewBox="'0 0 180 ' + height" preserveAspectRatio="none" aria-hidden="true">
          <path v-for="path in paths" :key="path.id" :d="path.path" :fill="path.color" :stroke="path.color" :class="{ faint: active && active !== path.id && paths.some(r => r.id === active) }"
            @pointerenter="active = path.id" @pointerleave="active = undefined" @click="emit('select', path)" />
        </svg>
        <Ring :slices="slices" :active="hovered?.id" interactive :width="11" @preview="active = $event" @select="follow">
          <strong :class="{ warning: left < 0 }">{{ allocated }}</strong>
          <span>{{ income ? $t('allocatedLabel') : $t('noIncome') }}</span>
        </Ring>
      </div>
      <ArrowRight v-else class="direction" aria-hidden="true" />
    </template>
  </div>
</template>

<style scoped>
.distribution {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 2fr);
  gap: 1.1rem;
  padding: .8rem 0 .45rem;
  font-size: .865rem;
  font-weight: 540;
}
.distribution > p { grid-column: 1/-1; }
.distribution p { font-weight: 450; color: var(--wt-text-muted); }
h3 { font-weight: 620; font-size: .85rem; display: flex; justify-content: space-between; gap: .4rem; flex-wrap: wrap; }
h3 span { color: var(--wt-text-muted); font-weight: 510; }
.incoming { grid-area: 1/1; }
.outgoing { grid-area: 1/3; }
.direction { grid-area: 1/2; width: 1rem; height: 1rem; margin-top: 1.6rem; color: var(--wt-text-muted); }
.parts { height: .85rem; display: flex; overflow: hidden; border-radius: 2rem; background: var(--wt-bg); margin-block: .52rem; }
.parts i { flex-basis: 0; box-shadow: inset 1.5px 0 var(--wt-surface); }
.parts i:first-child { box-shadow: none; }
.rows { display: grid; }
.outgoing .rows { grid-template-columns: repeat(auto-fit,minmax(min(100%,16rem),1fr)); gap: .15rem 1.45rem; }
.flow-row {
  display: grid;
  grid-template-columns: .62rem minmax(0,1fr) auto;
  align-items: center;
  gap: .6rem;
  border-radius: .65rem;
  padding: .3rem .46rem;
  min-height: 2.15rem;
  text-align: left;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.flow-row i { width: .62rem; height: .62rem; border-radius: 100%; background: var(--color); }
.flow-row.selected, .flow-row:hover { background: color-mix(in srgb,var(--color) 13%,var(--wt-surface)); }
.flow-row b { font-weight: 645; text-align: right; letter-spacing: -.012em; }
.bridge { display: none; }
.warning { color: var(--wt-danger); }
.parts i, .bridge path { transition: opacity .16s; }
.faint { opacity: .3; }
@container (min-width: 57rem) {
  .flows { grid-template-columns: minmax(0,1fr) minmax(16rem,1.26fr) minmax(0,1fr); align-items: center; gap: .6rem; padding-block: .3rem .56rem; }
  .flows h3, .flows .parts { display: none; }
  .flows .rows { grid-template-columns: minmax(0,1fr); gap: 0; grid-auto-rows: 2.5rem; }
  .flows .flow-row span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .flows .flow-row { height: 2.4rem; align-self: center; }
  .bridge { display: grid; grid-area: 1/2; grid-template-columns: 1fr auto 1fr; align-items: center; --diameter: 8.2rem; }
  .bridge svg { width: 100%; height: var(--span); }
  .bridge svg:last-of-type { grid-column: 3; }
  .bridge path { cursor: pointer; fill-opacity: .78; stroke-width: 1px; vector-effect: non-scaling-stroke; }
  .bridge strong { font-size: 1.47rem; font-weight: var(--display-weight); line-height: 1.35; letter-spacing: -.045em; }
  .bridge span { font-size: .74rem; color: var(--wt-text-muted); }
  .house-ring { grid-area: 1/2; }
}
@container (max-width: 56.99rem) {
  .distribution { grid-template-columns: minmax(0,1fr) 0 minmax(0,1fr); }
  .direction { display: none; }
}
@container (max-width: 39rem) {
  .distribution { display: flex; flex-direction: column; gap: .8rem; }
  .flow-row { min-height: 2.55rem; padding-inline: .12rem; font-size: .83rem; }
  .parts { height: .52rem; margin-bottom: .12rem; }
}
@media (prefers-reduced-motion: no-preference) {
  .bridge svg, .parts { animation: unfurl .7s cubic-bezier(.27,.12,.19,1) both; }
  .bridge svg:last-of-type { animation-delay: .25s; }
}
@keyframes unfurl { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
</style>
