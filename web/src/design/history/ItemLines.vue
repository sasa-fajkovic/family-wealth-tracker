<script setup lang="ts">
import { useRoute } from 'vue-router'
import Glyph from '../Glyph.vue'
import { formatEur, formatMonth, formatSignedEur } from '../../utils/format'
import { balancePage, pocketOf } from '../../utils/pocketWealth'
import type { ItemLine } from './history'

defineProps<{ lines: ItemLine[]; month: string }>()
defineEmits<{ edit: [line: ItemLine] }>()
const route = useRoute()
</script>

<template>
  <ul class="item-lines">
    <li v-for="line in lines" :key="line.item.id" class="item-line" :class="{ outside: !line.item.counted }">
      <RouterLink v-if="pocketOf(line.item.id)" class="cover" :to="balancePage(line.item.id, 'history', { month, query: $route.query })" :aria-label="line.item.name + ', ' + formatMonth(month)" />
      <button v-else-if="!line.ended" type="button" :aria-label="$t('editAmountFor') + ' ' + line.item.name + ', ' + formatMonth(month)" @click="$emit('edit', line)"></button>
      <Glyph :name="line.item.name + ' ' + line.item.category?.name" :icon="line.item.asset.icon ?? line.item.category?.icon"
        :color="line.item.category?.color" :item-color="line.item.asset.icon_color" :type="line.item.debt ? 'liability' : 'asset'" />
      <div class="item-text">
        <b v-if="pocketOf(line.item.id)">{{ line.item.name }}</b>
        <RouterLink v-else :to="{ path: '/data-points', query: { ...route.query, asset: line.item.id } }">{{ line.item.name }}</RouterLink>
        <p>{{ line.item.category?.name }} <template v-if="line.item.person"> · {{ line.item.person }}</template><template v-if="line.ended"> · {{ $t('closed') }}</template><template v-else-if="!line.entry"> · {{ $t('carriedFrom') }} {{ formatMonth(line.since, 'short') }}</template></p>
        <p v-if="line.entry?.notes" class="note-text">{{ line.entry.notes }}</p>
      </div>
      <span v-if="!line.item.counted" class="chip">{{ $t('notCounted') }}</span>
      <span class="item-change" :class="line.gain > 0 ? 'up' : line.gain < 0 ? 'down' : ''">{{ line.change ? formatSignedEur(line.change) : '' }}</span>
      <b>{{ formatEur(line.amount) }}</b>
    </li>
  </ul>
</template>

<style scoped>
.item-lines { margin: 0; padding: 0; list-style: none; }
.item-line { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto 8.2rem 8.8rem; gap: .75rem; align-items: center; padding: .55rem 1.15rem .55rem 2.6rem; font-size: .88rem; font-variant-numeric: tabular-nums; }
.item-line > :is(button, .cover) { position: absolute; inset: 0; }
.item-line > :is(button, .cover):focus-visible { outline-offset: -2px; }
.item-line:has(> :is(button, .cover):hover) { background: var(--wt-hover); }
.item-line > :not(button, .cover) { pointer-events: none; }
.item-line .house-glyph { width: 2.1rem; height: 2.1rem; }
.item-text { min-width: 0; overflow-wrap: anywhere; line-height: 1.4; }
.item-text b { font-weight: 600; }
.item-text a { position: relative; pointer-events: auto; font-weight: 600; color: var(--wt-text); }
.item-text a:hover { color: var(--wt-accent); text-decoration: underline; }
.item-text p { color: var(--wt-text-muted); font-size: .78rem; }
.item-line .chip { grid-column: 3; }
.item-change { grid-column: 4; }
.item-line > b { grid-column: 5; }
.item-line > b, .item-change { text-align: right; font-weight: 600; }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
.outside > b, .outside .item-change { color: var(--wt-text-muted); }
@media (max-width: 640px) {
  .item-line { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto 1fr; gap: .1rem .6rem; padding-inline: .85rem; }
  .item-line .house-glyph { grid-row: span 2; }
  .item-text { grid-row: span 2; }
  .item-line > b { grid-area: 1/3; line-height: 1.4; }
  .item-change { grid-area: 2/3; align-self: start; font-size: .8rem; }
  .item-line .chip { grid-column: 2/-1; justify-self: start; margin-top: .2rem; }
}
</style>
