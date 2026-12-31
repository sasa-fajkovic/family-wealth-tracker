<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, CircleCheck } from '@lucide/vue'
import { tr } from '../i18n'
import type { BudgetTotals } from '../types/budget'
import { budgetMoney } from '../utils/budget'
import { leftState } from '../utils/budgetAmounts'
import { partLabels, type PlanPart } from './plan'
import PlanIcon from './PlanIcon.vue'
import { onPhone, useSize } from './size'

type Target = PlanPart | 'moves'
const props = defineProps<{ totals: BudgetTotals }>()
defineEmits<{ select: [target: Target] }>()
const plot = ref<HTMLElement>()
const size = useSize(plot)
const uid = useId()
const colors = { costs: 'var(--chart-out)', pockets: 'var(--chart-fund)', wealth: 'var(--chart-blue)' }
const state = computed(() => leftState(props.totals))
const parts = computed((): { id: Target; label: string; total: number; color: string }[] => {
  const { totals } = props
  return [
    ...(['costs', 'pockets', 'wealth'] as const).map(id => ({ id, label: tr(partLabels[id]), total: totals[`${id}_cents`], color: colors[id] })).filter(({ id, total }) => id !== 'wealth' || total),
    ...totals.moved_out_cents ? [{ id: 'moves' as const, label: tr('movedOut'), total: totals.moved_out_cents, color: 'var(--chart-gold)' }] : [],
  ]
})
const resting = computed(() => props.totals.left_cents > 0)
const flow = computed(() => {
  const { width } = size.value
  const height = Math.max(0, size.value.height - 2)
  const edge = Math.max(16, Math.min(44, width * .0245), (width - 1280) / 2)
  const inner = width - edge * 2
  const [start, end] = onPhone.value ? [0, width * .2] : [edge + inner * .16, width - edge - Math.max(306, inner * .33)]
  const [middle, bend] = [height / 2, (start + end) / 2]
  const step = Math.max(0, height - 20) / parts.value.length
  const line = (y: number) => `M0 ${middle}H${start}C${bend} ${middle} ${bend} ${y} ${end} ${y}H${width}`
  return {
    width, start, end, middle,
    rest: resting.value ? line(height) : undefined,
    lines: parts.value.map((part, i) => ({ ...part, d: line(step * (i + 1)), place: { left: end + 'px', top: step * (i + 1) + 'px', width: `calc(100% - ${end}px - var(--page-inset))`, height: `min(2.75rem, ${step}px)` } })),
  }
})
</script>

<template>
  <section class="funnel" :aria-label="$t('whereItGoes')" :style="{ '--middle': flow.middle + 'px' }">
    <header>
      <div class="source">
        <button type="button" class="income" @click="$emit('select', 'income')">
          <span>{{ $t('income') }}<ChevronRight aria-hidden="true" /></span>
          <strong>{{ budgetMoney(totals.income_cents) }}</strong>
        </button>
        <div class="added">
          <button v-if="totals.from_pockets_cents" type="button" @click="$emit('select', 'moves')">
            <PlanIcon part="pockets" />{{ $t('fromPockets') }} <b>{{ budgetMoney(totals.from_pockets_cents) }}</b><ChevronRight aria-hidden="true" />
          </button>
          <button v-if="totals.moved_in_cents" type="button" @click="$emit('select', 'moves')">
            <ArrowDownLeft aria-hidden="true" class="out" />{{ $t('movedIn') }} <b>{{ budgetMoney(totals.moved_in_cents) }}</b><ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="balance" :class="state">
        <span><CircleCheck v-if="state === 'done'" aria-hidden="true" />{{ $t(state === 'over' ? 'shortfall' : 'incomeLeft') }}</span>
        <b data-testid="budget-remaining">{{ budgetMoney(totals.left_cents) }}</b>
      </div>
    </header>
    <div ref="plot" class="plot">
      <svg aria-hidden="true" width="100%" height="100%">
        <defs>
          <linearGradient :id="uid + 'rest'" gradientUnits="userSpaceOnUse" x1="0" :x2="flow.width" y1="0" y2="0">
            <stop stop-color="var(--chart-in)" /><stop offset=".45" stop-color="var(--chart-in)" stop-opacity=".7" /><stop offset=".97" stop-color="var(--chart-in)" stop-opacity="0" />
          </linearGradient>
          <linearGradient v-for="line in flow.lines" :id="uid + line.id" :key="line.id" gradientUnits="userSpaceOnUse" :x1="flow.start" :x2="flow.end" y1="0" y2="0">
            <stop stop-color="var(--chart-in)" /><stop offset="1" :stop-color="line.color" />
          </linearGradient>
        </defs>
        <path v-if="flow.rest" :d="flow.rest" :stroke="`url(#${uid}rest)`" />
        <g v-for="line in flow.lines" :key="line.id" class="stream" @click="$emit('select', line.id)">
          <path :d="line.d" stroke="transparent" class="reach" />
          <path :d="line.d" :stroke="`url(#${uid}${line.id})`" />
        </g>
        <rect class="entry" :width="Math.max(0, flow.end - 8)" height="100%" @click="$emit('select', 'income')" />
      </svg>
      <button v-for="line in flow.lines" :key="line.id" type="button" class="target" :style="line.place" @click="$emit('select', line.id)">
        <span><ArrowUpRight v-if="line.id === 'moves'" aria-hidden="true" class="out" /><PlanIcon v-else :part="line.id" />{{ line.label }}</span>
        <b>{{ budgetMoney(line.total) }}</b><ChevronRight aria-hidden="true" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.funnel { --high: 12.3rem; position: relative; flex: none; padding: 2.5rem 0 1.2rem; font-variant-numeric: tabular-nums; }
.plot { position: relative; height: var(--high); }
.plot > svg { position: absolute; inset: 0; animation: draw .9s cubic-bezier(.3, .1, .3, 1) backwards; }
path { fill: none; stroke-width: 2; }
.reach { stroke-width: 24; }
.entry { fill: transparent; }
.stream, .entry { cursor: pointer; }
.stream { transition: opacity .2s; }
.plot:has(.stream:hover) .stream:not(:hover) { opacity: .5; }
header { position: absolute; inset: auto 0 1.2rem; height: var(--high); pointer-events: none; }
header button { pointer-events: auto; }
.source, .balance { position: absolute; left: var(--page-inset); z-index: 1; }
.source { bottom: calc(100% - var(--middle) + .8rem); display: grid; justify-items: start; }
.balance { top: calc(var(--middle) + 1rem); display: flex; align-items: center; gap: .75rem; font-weight: 510; color: var(--wt-text-muted); }
.balance b { font-size: 1.2rem; }
span, .added button { display: flex; align-items: center; gap: .45rem; }
button { text-align: left; }
button:hover span, .funnel:has(.entry:hover) .income span, .added button:hover { text-decoration: underline; text-underline-offset: .22em; }
.income span { font-size: var(--step-size); font-weight: 570; }
.income strong { display: block; font-size: clamp(2rem, 3vw, 2.6rem); font-weight: 680; letter-spacing: -.055em; line-height: 1.13; white-space: nowrap; }
.added { display: flex; gap: 1.4rem; white-space: nowrap; }
.added button { min-height: 2.75rem; font-size: .9rem; }
.out { color: var(--chart-gold); }
.done { color: var(--wt-positive); }
.over { color: var(--wt-danger); }
b { font-weight: 630; letter-spacing: -.025em; white-space: nowrap; }
.target { position: absolute; transform: translateY(-100%); display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: .55rem; font-size: clamp(.95rem, 1.2vw, 1.06rem); font-weight: 540; letter-spacing: -.02em; }
.target b { font-size: 1.1em; }
.target > svg, .income svg, .added svg:last-child { color: var(--wt-text-muted); }
@media (min-width: 768px) and (max-width: 1279px) {
  .added { display: grid; gap: 0; }
  .added button { min-height: 2.2rem; }
}
@media (max-width: 767px) {
  .funnel { --high: 10.4rem; padding-top: .6rem; }
  header { position: static; display: grid; grid-template-columns: 1fr auto; align-content: start; gap: 0 .4rem; height: auto; min-height: 4.7rem; margin: 0 var(--page-inset) .2rem; }
  .source { display: contents; }
  .balance { position: static; }
  .income strong { font-size: clamp(1.65rem, 8.3vw, 2.35rem); }
  .balance { display: grid; gap: .1rem; justify-items: end; padding-top: .15rem; font-size: .89rem; }
  .balance span { gap: .25rem; }
  .balance b { font-size: 1.12rem; }
  .added { grid-area: 2 / 1 / auto / -1; flex-wrap: wrap; gap: 0 1.2rem; }
  .added button { position: relative; gap: .3rem; min-height: 1.9rem; font-size: .86rem; }
  .added button::after { content: ''; position: absolute; inset: -.2rem 0 -.6rem; }
  .target { gap: .35rem; font-size: min(.9rem, 3.84vw); }
  .target span { gap: .35rem; }
  .target b { font-size: 1.08em; }
}
@media (max-width: 360px) { .target span svg { display: none; } }
@keyframes draw { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
@media (prefers-reduced-motion: reduce) { .plot > svg { animation: none; } }
</style>
