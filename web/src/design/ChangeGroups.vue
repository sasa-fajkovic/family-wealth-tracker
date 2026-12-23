<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { formatEur, formatSignedEur } from '../utils/format'
import { owed } from '../utils/debts'

interface Change {
  id: string
  label: string
  delta: number | null
  before?: number | null
  after?: number | null
  debt?: boolean
}
const props = defineProps<{ groups: (Change & { color: string; items: (Change & { note?: string })[] })[] }>()
const largest = computed(() => Math.max(.01, ...props.groups.map(row => Math.abs(row.delta ?? 0))))
const tone = (delta: number | null) => delta && delta > 0 ? 'gain' : delta && delta < 0 ? 'loss' : 'same'
const change = ({ delta, debt }: Change) => delta ? formatSignedEur(debt ? -delta : delta) : formatEur(delta)
const steps = ({ before = null, after = null, debt }: Change) => [before, after].map(value => formatEur(debt ? owed(value) : value)).join(' → ')
</script>

<template>
  <details v-for="group in groups" :key="group.id" class="change-group" :style="{ '--tint': group.color }">
    <summary :class="tone(group.delta)">
      <span class="caption"><ChevronRight aria-hidden="true" /><span>{{ group.label }}<small v-if="group.after !== undefined">{{ steps(group) }}</small></span></span>
      <span class="track" aria-hidden="true">
        <i v-if="group.delta" :style="{width: Math.abs(group.delta) * 50 / largest + '%'}" />
      </span>
      <strong>{{ change(group) }}</strong>
    </summary>
    <RouterLink v-for="item of group.items" :key="item.id" class="item" :to="{path:'/data-points', query:{asset:item.id}}">
      <span>
        <b>{{ item.label }}</b>
        <small>{{ steps(item) }}<template v-if="item.note"> · {{ item.note }}</template></small>
      </span>
      <strong :class="tone(item.delta)">{{ change(item) }}</strong>
    </RouterLink>
  </details>
</template>

<style scoped>
.change-group { font-size: .86rem; min-width: 0; font-variant-numeric: tabular-nums; }
.caption, .item { display: flex; align-items: center; gap: .45rem; }
.item { justify-content: space-between; }
small { display: block; margin-top: .12rem; color: var(--wt-text-muted); font-size: .8rem; font-weight: 400; }
summary { display: grid; grid-template-columns: minmax(0,1.25fr) minmax(0,1.5fr) minmax(8rem,1fr); align-items: center; gap: .65rem; cursor: pointer; min-height: 2.85rem; padding: .5rem; border-radius: .55rem; }
summary::-webkit-details-marker { display: none; }
details[open] summary, summary:hover, .item:hover { background: var(--wt-hover); }
summary:focus-visible, .item:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
.caption { color: var(--wt-text); font-weight: 600; overflow-wrap: anywhere; min-width: 0; }
.caption > span { min-width: 0; }
.caption::before { content: ''; width: .56rem; height: .56rem; background: var(--tint); border-radius: 50%; flex: none; }
.caption svg { order: -1; width: .92rem; height: .92rem; flex: none; color: var(--wt-text-muted); }
details[open] .caption svg { transform: rotate(90deg); }
.change-group .gain { color: var(--wt-positive); }
.change-group .loss { color: var(--wt-danger); }
.change-group .same { color: var(--wt-text-muted); }
.track { position: relative; height: .5rem; background: var(--wt-hover); border-radius: 1rem; }
.track::before { content: ''; position: absolute; left: 50%; height: 1rem; bottom: -.25rem; width: 1px; background: var(--wt-field-border); }
.track i { display: block; position: absolute; height: 100%; min-width: 3px; border-radius: 1rem; left: 50%; background: currentColor; transform-origin: left; }
.loss .track i { left: auto; right: 50%; transform-origin: right; }
.item { padding: .6rem .5rem .6rem 1.8rem; border-left: 2px solid var(--tint); font-size: .84rem; }
.item > span { min-width: 0; overflow-wrap: anywhere; }
.item b { font-weight: 500; }
strong { font-weight: 650; text-align: right; overflow-wrap: anywhere; }
@media (prefers-reduced-motion: no-preference) {
  .track i { animation: grow .48s cubic-bezier(.22,.7,.25,1) both; }
}
@keyframes grow { from { transform: scaleX(0); } }
@container (max-width: 30rem) {
  summary { grid-template-columns: minmax(0,1fr) minmax(0,auto); gap: .5rem; padding: .65rem .25rem; }
  .track { grid-area: 2/1/3/-1; height: .35rem; }
  .track::before { height: .75rem; bottom: -.2rem; }
  .item { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: baseline; gap: 0 .5rem; padding-inline: .5rem .25rem; }
  .item > span { display: contents; }
  .item small { grid-area: 2/1/3/-1; }
}
</style>
