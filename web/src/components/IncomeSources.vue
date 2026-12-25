<script setup lang="ts">
import { computed } from 'vue'
import { Check, ChevronRight } from '@lucide/vue'
import type { IncomeHistory } from '../utils/income'
import { formatEur } from '../utils/format'
import { formatShare } from '../utils/formatters'

const props = defineProps<{ history: IncomeHistory; period: string }>()
defineEmits<{ select: [id: string]; reset: [] }>()
const switches = computed(() => props.history.grouping !== 'person')
const titles = { person: 'incomeByPerson', type: 'incomeByCategory', source: 'incomeSources' }
</script>

<template>
  <section class="wt-card sources" :class="{ linked: !switches }">
    <header>
      <h2>{{ $t(titles[history.grouping]) }}</h2>
      <span>{{ period }}</span>
    </header>
    <slot />
    <div v-for="row in history.rows" :key="row.id" class="source-item">
      <button
        type="button" class="source-row" :class="{ excluded: row.disabled }"
        :aria-pressed="switches ? !row.disabled : undefined" :style="{ '--source': row.color }"
        @click="$emit('select', row.id)"
      >
        <span class="source-icon" :class="{ 'source-check': switches }" aria-hidden="true"><Check v-if="switches && !row.disabled" /></span>
        <span class="source-label">{{ row.name }}</span>
        <span aria-hidden="true" class="source-meter"><i :style="{ width: Math.min(100, Math.max(0, row.share ?? 0)) + '%' }" /></span>
        <span class="source-percent">{{ row.total === null ? $t('futureOnly') : row.share === null ? '—' : formatShare(row.share / 100) }}</span>
        <strong>{{ formatEur(row.total) }}</strong>
        <ChevronRight v-if="!switches" class="source-link" aria-hidden="true" />
        <span v-if="!switches" class="sr-only"> {{ $t('showOnlyThisPerson') }}</span>
      </button>
    </div>
    <p class="source-total"><span>{{ $t('periodTotal') }}</span><strong>{{ formatEur(history.total) }}</strong></p>
    <footer>
      <button v-if="history.rows.some(row => row.disabled)" type="button" @click="$emit('reset')">{{ $t('showAll') }}</button>
      <slot name="foot" />
    </footer>
  </section>
</template>

<style scoped>
.sources { padding: var(--panel-pad); font-size: .9rem; font-variant-numeric: tabular-nums; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .1rem 1rem; margin-bottom: .8rem; }
header span { color: var(--wt-text-muted); font-size: .82rem; }
.source-item { border-top: 1px solid var(--wt-surface-border); }
.source-row { display: grid; grid-template-columns: 1rem minmax(7rem, 1.1fr) minmax(0, 2fr) minmax(4rem, auto) 8.5rem; gap: .9rem; align-items: center; width: calc(100% + 1rem); min-height: 3.4rem; margin-inline: -.5rem; padding: .45rem .5rem; border-radius: var(--wt-radius); color: var(--wt-text); text-align: left; }
.linked .source-row { grid-template-columns: 1rem minmax(7rem, 1.1fr) minmax(0, 2fr) minmax(4rem, auto) 8.5rem 1rem; }
.source-row:hover { background: var(--wt-hover); }
.source-row:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
.source-icon { width: .7rem; height: .7rem; border-radius: 50%; background: var(--source); }
.source-check { display: grid; place-items: center; width: 1rem; height: 1rem; border: 1px solid var(--wt-field-border); border-radius: .27rem; background: var(--wt-surface); }
[aria-pressed=true] > .source-check { border-color: transparent; background: color-mix(in srgb, var(--source) 72%, #112950); color: white; }
.source-check svg { width: .8rem; height: .8rem; stroke-width: 3; }
.source-label { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.source-percent { color: var(--wt-text-muted); font-size: .82rem; text-align: right; }
strong { font-weight: 640; text-align: right; }
.source-meter { height: .42rem; border-radius: 1rem; background: var(--wt-hover); overflow: hidden; }
.source-meter i { display: block; height: 100%; border-radius: inherit; background: var(--source); }
.source-link { width: 1rem; height: 1rem; color: var(--wt-text-muted); }
.excluded { color: var(--wt-text-muted); }
.excluded :is(strong, .source-label) { text-decoration: line-through; }
.source-total { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .1rem 1rem; padding-block: .9rem; border-top: 1px solid var(--wt-surface-border); font-weight: 600; }
.linked .source-total { padding-right: 1.9rem; }
footer { display: flex; flex-wrap: wrap; align-items: center; gap: .1rem 1.5rem; margin-bottom: -.6rem; padding-top: .45rem; border-top: 1px solid var(--wt-surface-border); font-size: .82rem; }
footer > :deep(:is(a, button)) { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.75rem; font-weight: 600; }
footer > :deep(a) { margin-left: auto; }
footer > :deep(:is(a, button):hover) { text-decoration: underline; }
footer :deep(svg) { width: 1rem; height: 1rem; }
@media (max-width: 760px) {
  .source-row { grid-template: 'icon name amount' auto '. meter share' auto / 1rem minmax(0, 1fr) auto; gap: .3rem .7rem; padding-block: .75rem; }
  .linked .source-row { grid-template: 'icon name amount link' auto '. meter share link' auto / 1rem minmax(0, 1fr) auto 1rem; }
  .linked .source-total { padding-right: 1.7rem; }
  .source-icon { grid-area: icon; }
  .source-label { grid-area: name; }
  .source-meter { grid-area: meter; }
  .source-percent { grid-area: share; }
  .source-row strong { grid-area: amount; }
  .source-link { grid-area: link; }
}
</style>
