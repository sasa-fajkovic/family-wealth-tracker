<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { ChevronRight } from '@lucide/vue'
import { formatEur } from '../../utils/format'
import { formatShare, formatWholeEur } from '../../utils/formatters'
import Change from './Change.vue'
import type { Row } from './timeline'

const props = defineProps<{ title: string; note?: string; rows: Row[]; later?: boolean; to?: (row: Row) => RouteLocationRaw | undefined }>()
const emit = defineEmits<{ pick: [row: Row] }>()
const owned = computed(() => props.rows.filter(row => row.share))
const largest = computed(() => Math.max(1, ...props.rows.map(row => Math.abs(row.value))))
const amount = (value: number) => props.later ? formatWholeEur(value) : formatEur(value)
function part(row: Row) {
  const link = props.to?.(row)
  if (link) return { is: RouterLink, props: { to: link } }
  if (props.to) return { is: 'button', props: { type: 'button', onClick: () => emit('pick', row) } }
  return { is: 'summary', props: {} }
}
</script>

<template>
  <section class="wt-card own-list">
    <header>
      <h2>{{ title }}</h2>
      <span v-if="note">{{ note }}</span>
    </header>
    <div v-if="owned.length > 1" class="own-mix" aria-hidden="true">
      <i v-for="row in owned" :key="row.id" :style="{ flexGrow: row.share!, background: row.color }" />
    </div>
    <component :is="to ? 'div' : 'details'" v-for="row in rows" :key="row.id" class="own-group" :style="{ '--tint': row.color }">
      <component :is="part(row).is" v-bind="part(row).props" class="own-row">
        <i class="own-dot" aria-hidden="true" />
        <span class="own-name">{{ row.name }}<small><template v-if="row.debt">{{ $t('owed') }}</template><template v-else-if="row.share">{{ formatShare(row.share) }} {{ $t('ofAssets') }}</template><template v-if="row.note"> · {{ row.note }}</template></small></span>
        <span class="own-bar" aria-hidden="true"><i v-if="row.value" :style="{ width: Math.abs(row.value) / largest * 100 + '%' }" /></span>
        <Change v-if="row.change" class="own-change" :value="row.change" :debt="row.debt" /><span v-else class="own-change" />
        <strong>{{ amount(row.value) }}</strong>
        <ChevronRight aria-hidden="true" />
      </component>
      <template v-if="!to">
        <RouterLink v-for="item in row.items" :key="item.id" class="own-item" :to="{ path: '/data-points', query: { asset: item.id } }">
          <span>{{ item.name }}<small>{{ item.note }}</small></span>
          <Change v-if="item.change" class="own-change" :value="item.change" :debt="item.debt" /><span v-else class="own-change" />
          <strong>{{ amount(item.value) }}</strong>
        </RouterLink>
      </template>
    </component>
  </section>
</template>

<style scoped>
.own-list { padding: var(--panel-pad); font-size: .9rem; font-variant-numeric: tabular-nums; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .1rem 1rem; margin-bottom: .8rem; }
header span { color: var(--wt-text-muted); font-size: .82rem; }
.own-mix { display: flex; gap: 2px; height: 1rem; margin-bottom: .6rem; border-radius: 1rem; overflow: hidden; }
.own-mix i { flex-basis: 0; min-width: 3px; }
.own-group { border-top: 1px solid var(--wt-surface-border); }
.own-row { display: grid; grid-template-columns: auto minmax(7rem, 1.1fr) minmax(0, 2fr) 7.5rem 8.5rem 1rem; gap: .9rem; align-items: center; width: calc(100% + 1rem); min-height: 3.4rem; margin-inline: -.5rem; padding: .45rem .5rem; border-radius: var(--wt-radius); color: var(--wt-text); font-size: .9rem; font-weight: 450; text-align: left; list-style: none; cursor: pointer; }
.own-row::-webkit-details-marker { display: none; }
.own-row:hover, .own-item:hover { background: var(--wt-hover); }
.own-row:focus-visible, .own-item:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
.own-dot { width: .7rem; height: .7rem; border-radius: 50%; background: var(--tint); }
.own-name { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
small { display: block; margin-top: .05rem; color: var(--wt-text-muted); font-size: .78rem; font-weight: 450; }
.own-bar { height: .42rem; border-radius: 1rem; background: var(--wt-hover); overflow: hidden; }
.own-bar i { display: block; height: 100%; min-width: 3px; border-radius: inherit; background: var(--tint); }
.own-change { text-align: right; font-size: .86rem; }
strong { font-weight: 640; text-align: right; }
svg { width: 1rem; height: 1rem; color: var(--wt-text-muted); }
details[open] svg { transform: rotate(90deg); }
.own-item { display: grid; grid-template-columns: minmax(0, 1fr) 7.5rem 8.5rem; gap: .9rem; align-items: center; min-height: 2.9rem; margin-left: .75rem; padding: .4rem 1.4rem .4rem 1rem; border-left: 2px solid var(--tint); font-size: .86rem; }
details[open] { padding-bottom: .5rem; }
.own-item span { min-width: 0; overflow-wrap: anywhere; }
.own-item strong { font-weight: 560; }
@media (max-width: 760px) {
  .own-row { grid-template-columns: auto minmax(0, 1fr) auto 1rem; gap: .05rem .7rem; }
  .own-bar { display: none; }
  .own-row > :is(.own-dot, svg) { grid-row: 1 / span 2; }
  .own-row > .own-name { grid-area: 1/2/3/3; }
  .own-row > strong { grid-area: 1/3; }
  .own-row > .own-change { grid-area: 2/3; }
  .own-row > svg { grid-column: 4; }
  .own-row > strong:has(+ svg):nth-last-child(2) { align-self: end; }
  .own-item { grid-template-columns: minmax(0, 1fr) auto; gap: .05rem .7rem; padding-inline: .8rem 1.7rem; }
  .own-item > span:first-child { grid-row: 1 / span 2; }
  .own-item > strong { grid-area: 1/2; }
  .own-item > .own-change { grid-area: 2/2; }
}
</style>
