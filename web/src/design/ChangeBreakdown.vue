<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref } from 'vue'
import { ArrowRight, ChevronRight } from '@lucide/vue'
import type { SummaryResponse } from '../types'
import { formatEur, formatMonth, formatSignedEur } from '../utils/format'
import { balanceChanges, type ItemChange } from './balanceChanges'

const props = defineProps<{ timeline: SummaryResponse; start: number; end: number }>()
const groups = computed(() => balanceChanges(props.timeline, props.start, props.end))
const expanded = ref(false)
const visible = computed(() => expanded.value ? groups.value : groups.value.slice(0, 4))
const oneSided = computed(() => groups.value.flatMap(group => group.items).filter(item => item.before === null || item.after === null))
const oneSidedSum = computed(() => oneSided.value.reduce((sum, item) => sum + item.delta, 0))
const largest = computed(() => Math.max(.01, ...groups.value.map(row => Math.abs(row.delta))))
const month = (index: number) => formatMonth(props.timeline.months[index], 'short')
function status(item: ItemChange) {
  if (item.closed) return tr('closed') + ' ' + formatMonth(item.closed, 'short')
  if (item.after === null) return tr('noLongerIncluded')
  if (item.before === null) return tr('newInThisPeriod')
  if (item.carriedFrom) return tr('carriedFrom') + ' ' + formatMonth(item.carriedFrom, 'short')
  return ''
}
</script>

<template>
  <section class="changes" :aria-label="$t('whatChanged')">
    <header>
      <h3>{{ $t('whatChangedLabel') }}</h3>
      <span>{{ month(start) }} <ArrowRight :size="14" aria-hidden="true" /> {{ month(end) }}</span>
    </header>
    <div v-if="groups.length" class="entries" role="group" :aria-label="$t('changesByCategory')">
      <details v-for="group in visible" :key="group.id" :style="{ '--tint': group.color }">
        <summary :class="group.delta > 0 ? 'gain' : group.delta < 0 ? 'loss' : ''">
          <span class="caption"><ChevronRight aria-hidden="true" />{{ group.label }}</span>
          <span class="track" aria-hidden="true">
            <i v-if="group.delta" :style="{width: Math.abs(group.delta) * 50 / largest + '%'}" />
          </span>
          <strong>{{ group.delta ? formatSignedEur(group.delta) : formatEur(0) }}</strong>
        </summary>
        <RouterLink v-for="item of group.items" :key="item.id" class="item" :to="{path:'/data-points', query:{asset:item.id}}">
          <span>
            <b>{{ item.label }}</b>
            <small>{{ formatEur(item.before) }} → {{ formatEur(item.after) }}<template v-if="status(item)"> · {{ status(item) }}</template></small>
          </span>
          <strong :class="item.delta > 0 ? 'gain' : 'loss'">{{ formatSignedEur(item.delta) }}</strong>
        </RouterLink>
      </details>
      <button v-if="groups.length > 4" type="button" class="more" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? $t('showFewer') : $t('showAllCategoriesCount', { count: groups.length }) }}
      </button>
    </div>
    <p v-else class="none">{{ $t('noBalancesChangedBetweenTheseMonths') }}</p>
    <p v-if="oneSided.length">{{ $t('onlyAtOneDate', { count: oneSided.length, amount: formatSignedEur(oneSidedSum) }, oneSided.length) }}</p>
    <footer>
      <span>{{ month(start) }}<strong>{{ formatEur(timeline.totals[start]) }}</strong></span>
      <ArrowRight :size="16" aria-hidden="true" />
      <span>{{ month(end) }}<strong>{{ formatEur(timeline.totals[end]) }}</strong></span>
    </footer>
  </section>
</template>

<style scoped>
.changes { font-size: .86rem; container-type: inline-size; min-width: 0; font-variant-numeric: tabular-nums; }
header, footer, header span, .caption, .item { display: flex; align-items: center; gap: .45rem; }
header, footer, .item { justify-content: space-between; }
header { margin-bottom: .45rem; flex-wrap: wrap; }
h3 { font-weight: 650; font-size: 1rem; }
header span, footer, small, p { color: var(--wt-text-muted); font-size: .8rem; }
.more { display: block; color: var(--wt-accent); font-weight: 600; margin-inline: auto; padding: .5rem .85rem; border-radius: .5rem; }
.more:hover { background: var(--wt-hover); }
summary { display: grid; grid-template-columns: minmax(0,1.25fr) minmax(0,1.5fr) minmax(8rem,1fr); align-items: center; gap: .65rem; cursor: pointer; min-height: 2.85rem; padding: .5rem; border-radius: .55rem; }
summary::-webkit-details-marker { display: none; }
details[open] summary, summary:hover, .item:hover { background: var(--wt-hover); }
summary:focus-visible, .item:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
.caption { color: var(--wt-text); font-weight: 600; overflow-wrap: anywhere; }
.caption::before { content: ''; width: .56rem; height: .56rem; background: var(--tint); border-radius: 50%; flex: none; }
.caption svg { order: -1; width: .92rem; height: .92rem; flex: none; color: var(--wt-text-muted); }
details[open] .caption svg { transform: rotate(90deg); }
.changes .gain { color: var(--wt-positive); }
.changes .loss { color: var(--wt-danger); }
.track { position: relative; height: .5rem; background: var(--wt-hover); border-radius: 1rem; }
.track::before { content: ''; position: absolute; left: 50%; height: 1rem; bottom: -.25rem; width: 1px; background: var(--wt-field-border); }
.track i { display: block; position: absolute; height: 100%; min-width: 3px; border-radius: 1rem; left: 50%; background: currentColor; transform-origin: left; }
.loss .track i { left: auto; right: 50%; transform-origin: right; }
.item { padding: .6rem .5rem .6rem 1.8rem; border-left: 2px solid var(--tint); font-size: .84rem; }
.item > span { min-width: 0; overflow-wrap: anywhere; }
.item b { font-weight: 500; }
.item small { display: block; margin-top: .12rem; }
strong { font-weight: 650; text-align: right; overflow-wrap: anywhere; }
p { padding: .6rem .5rem 0; }
.none { padding-block: 2.5rem; text-align: center; }
footer { margin-top: .85rem; padding-top: .65rem; border-top: 1px solid var(--wt-surface-border); }
footer span { display: flex; align-items: baseline; gap: .25rem .65rem; flex-wrap: wrap; }
footer strong { text-align: inherit; color: var(--wt-text); font-size: .92rem; }
footer span:last-child { justify-content: flex-end; text-align: right; }
footer svg { flex: none; }
@media (prefers-reduced-motion: no-preference) {
  .track i { animation: grow .48s cubic-bezier(.22,.7,.25,1) both; }
}
@keyframes grow { from { transform: scaleX(0); } }
@container (max-width: 30rem) {
  summary { grid-template-columns: minmax(0,1fr) minmax(0,auto); gap: .5rem; padding: .65rem .25rem; }
  .track { grid-area: 2/1/3/-1; height: .35rem; }
  .track::before { height: .75rem; bottom: -.2rem; }
  .item { padding-inline: .5rem; flex-wrap: wrap; }
  .item strong { margin-left: auto; }
}
</style>
