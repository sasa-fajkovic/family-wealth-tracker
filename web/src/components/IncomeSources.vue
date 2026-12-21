<script setup lang="ts">
import { computed } from 'vue'
import { Check, ChevronRight } from '@lucide/vue'
import type { IncomeGrouping, IncomeRow } from '../utils/income'
import { formatEur } from '../utils/format'

const props = defineProps<{ rows: IncomeRow[]; grouping: IncomeGrouping }>()
defineEmits<{ select: [id: string]; reset: [] }>()
const individual = computed(() => props.grouping !== 'person')
const canReset = computed(() => individual.value && props.rows.some(row => row.disabled))
function percentage(value: number | null) {
  if (value === null) return '—'
  if (value > 0 && value < 0.1) return '<0.1%'
  return value.toFixed(1) + '%'
}
</script>

<template>
  <section class="wt-card sources source-bars">
    <header>
      <h2>{{ grouping === 'type' ? $t('incomeByCategory') : individual ? $t('incomeSources') : $t('incomeByPerson') }}</h2>
      <button v-if="canReset" type="button" class="reset" @click="$emit('reset')">{{ $t('showAll') }}</button>
    </header>
    <p>{{ grouping === 'type' ? $t('selectTheCategoriesToInclude') : individual ? $t('selectTheSourcesToInclude') : $t('chooseAPersonToSeeTheirSources') }}</p>
    <button
      v-for="row in rows" :key="row.id" type="button"
      class="wt-touch-row source-row" :class="{ excluded: row.disabled }"
      :aria-pressed="individual ? !row.disabled : undefined" :style="{ '--source': row.color }"
      @click="$emit('select', row.id)"
    >
      <span class="source-icon" :class="{ 'source-check': individual }" aria-hidden="true">
        <Check v-if="individual && !row.disabled" />
      </span>
      <span class="source-label">{{ row.name }}</span>
      <strong>{{ formatEur(row.total) }}</strong>
      <span class="source-percent">{{ row.total === null ? $t('futureOnly') : percentage(row.share) }}</span>
      <span aria-hidden="true" class="source-meter">
        <i :style="{ width: Math.min(100, Math.max(0, row.share ?? 0)) + '%' }" />
      </span>
      <ChevronRight v-if="!individual" class="source-link" aria-hidden="true" />
      <span v-if="!individual" class="sr-only"> {{ $t('showOnlyThisPerson') }}</span>
    </button>
    <div class="source-note">{{ $t('shareOfNetIncomeForTheSelectedPeriod') }}</div>
  </section>
</template>

<style scoped>
.sources { container-type: inline-size; min-width: 0; padding: 1rem; color: var(--wt-text); }
.sources header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .3rem; }
.sources h2 { font-size: .9rem; font-weight: 600; }
.sources p,.source-note { margin: .28rem 0 .6rem; color: var(--wt-text-muted); font-size: .8rem; line-height: 1.4; }
.sources button { color: inherit; background: transparent; border: 0; border-radius: var(--wt-radius); }
.sources button:hover { background: var(--wt-hover); }
.sources .reset { font-weight: 600; font-size: .8rem; color: var(--wt-accent); padding: .5rem; margin-block: -.35rem; }
.source-row { display: grid; width: 100%; text-align: left; align-items: center; gap: .25rem .55rem; padding: .4rem; font-size: .875rem; grid-template-columns: 1rem minmax(0,1fr) auto minmax(4rem,auto); font-variant-numeric: tabular-nums; }
.source-label,.source-row strong,.source-percent { overflow-wrap: anywhere; min-width: 0; }
.source-row strong { text-align: right; font-weight: 600; }
.source-icon { width: .68rem; height: .68rem; background: var(--source); border-radius: 50%; justify-self: center; }
.source-check { display: grid; place-items: center; width: 1rem; height: 1rem; border-radius: .27rem; background: var(--wt-surface); border: 1px solid var(--wt-field-border); }
.source-row[aria-pressed=true] .source-check { background: color-mix(in srgb, var(--source) 72%, #112950); border-color: transparent; color: white; }
.source-check svg { width: .8rem; height: .8rem; stroke-width: 3; }
.source-percent { font-size: .795rem; text-align: right; color: var(--wt-text-muted); }
.source-bars { padding: var(--panel-pad); }
.source-bars .source-row { grid-template-columns: 1rem minmax(0,1fr) auto; grid-template-areas: 'icon name amount' 'empty meter share'; padding: .75rem .4rem; gap: .28rem .58rem; }
.source-bars .source-icon { grid-area: icon; }
.source-bars .source-label { grid-area: name; font-weight: 500; }
.source-bars strong { grid-area: amount; font-size: .94rem; }
.source-bars .source-percent { grid-area: share; }
.source-bars .source-row:has(.source-link) { grid-template-columns: .8rem minmax(0,1fr) auto .9rem; grid-template-areas: 'icon name amount link' '. meter share link'; }
.source-link { grid-area: link; width: 1rem; height: 1rem; color: var(--wt-text-muted); }
.source-meter { grid-area: meter; width: 100%; height: .38rem; border-radius: 1rem; background: var(--wt-surface-border); }
.source-meter i { display: block; height: 100%; border-radius: inherit; background: var(--source); transition: width .3s ease; }
.source-note { font-size: .765rem; margin: .65rem 0 0; padding-top: .8rem; border-top: 1px solid var(--wt-surface-border); }
.excluded { color: var(--wt-text-muted); }
.excluded :is(strong,.source-label) { text-decoration: line-through; color: var(--wt-text-muted); }
@media (prefers-reduced-motion: no-preference) {
  .source-meter i { transform-origin: left; animation: draw-meter .6s ease; }
}
@container (max-width: 23rem) {
  .source-row { grid-template-columns: 1rem minmax(0,1fr) minmax(0,auto); grid-template-areas: 'icon name name' '. amount share'; }
  .source-row strong { grid-area: amount; text-align: left; }
  .source-icon { grid-area: icon; }
  .source-label { grid-area: name; }
  .source-percent { grid-area: share; }
  .source-bars .source-row,.source-bars .source-row:has(.source-link) { grid-template-columns: 1rem minmax(0,1fr) minmax(0,auto) auto; grid-template-areas: 'icon name name link' '. amount share link' '. meter meter link'; padding-inline: .1rem; }
  .source-bars .source-row strong { text-align: left; }
}
</style>