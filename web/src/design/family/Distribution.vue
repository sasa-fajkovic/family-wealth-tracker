<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { budgetMoney } from '../../utils/budget'
import { allocationLabel, type Flow } from '../flow'
import type { PlanPart } from '../plan'

const props = defineProps<{ sources: Flow[]; destinations: Flow[]; left: number }>()
defineEmits<{ select: [part: PlanPart] }>()
const active = ref<string>()
const total = computed(() => props.sources.reduce((sum, row) => sum + row.value, 0))
const income = computed(() => total.value + Math.min(props.left, 0))
const allocated = computed(() => allocationLabel(income.value, income.value - props.left))
const sides = computed(() => [props.sources, props.destinations])
</script>

<template>
  <div class="distribution">
    <section v-for="(rows, side) in sides" :key="side" :class="side ? 'outgoing' : 'incoming'" :aria-label="side ? $t('costsPocketsWealth') : $t('incomeSources')">
      <h3>{{ side ? $t('costsPocketsWealth') : $t('incomeSources') }} <span v-if="side && income" :class="{ warning: left < 0 }">{{ allocated }} {{ $t('allocated') }}</span></h3>
      <div class="parts" aria-hidden="true">
        <i v-for="row in rows" :key="row.id" :class="{ faint: active !== row.id && rows.some(({ id }) => id === active) }"
          :style="{ background: row.color, flexGrow: row.value }" @pointerenter="active = row.id" @pointerleave="active = undefined" />
      </div>
      <div class="rows">
        <p v-if="!rows.length">{{ $t('noIncomeYet') }}</p>
        <component :is="row.target ? 'button' : 'div'" v-for="row in rows" :key="row.id" :type="row.target && 'button'" class="flow-row" :title="row.label"
          :class="{ selected: active === row.id, warning: row.id === 'gap' }" :style="{ '--color': row.color }"
          @focus="active = row.id" @blur="active = undefined" @pointerenter="active = row.id" @pointerleave="active = undefined"
          @click="row.target && $emit('select', row.target)">
          <i aria-hidden="true" /><span>{{ row.label }}</span><b>{{ budgetMoney(row.value) }}</b>
        </component>
      </div>
    </section>
    <ArrowRight class="direction" aria-hidden="true" />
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
  overflow-wrap: anywhere;
}
.flow-row i { width: .62rem; height: .62rem; border-radius: 100%; background: var(--color); }
.flow-row.selected, .flow-row:hover { background: color-mix(in srgb,var(--color) 13%,var(--wt-surface)); }
.flow-row b { font-weight: 645; text-align: right; letter-spacing: -.012em; }
.warning { color: var(--wt-danger); }
.parts i { transition: opacity .16s; }
.faint { opacity: .3; }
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
  .parts { animation: unfurl .7s cubic-bezier(.27,.12,.19,1) both; }
}
@keyframes unfurl { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
</style>
