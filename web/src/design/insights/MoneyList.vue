<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Maximize2, Minus } from '@lucide/vue'
import FullCard from '../../components/ui/FullCard.vue'
import { formatEur } from '../../utils/format'
import { formatShare } from '../../utils/formatters'
import type { Tone } from '../wealth/wide'
import type { Grouping, MoneyRow } from './money'

const props = defineProps<{ name: string; title: string; tone: Tone; rows: MoneyRow[]; total: number | null; period: string; empty: string; groupings: { id: Grouping; label: string }[]; state: MoneyRow['state'] }>()
const grouping = defineModel<Grouping>({ required: true })
defineEmits<{ toggle: [row: MoneyRow]; all: [] }>()

const pressed = (state: MoneyRow['state']) => state === 'part' ? 'mixed' : state === 'on'
const few = 8
const whole = ref(false)
const long = computed(() => props.rows.length > few + 2)
const largest = computed(() => new Set([...props.rows].sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity)).slice(0, few)))
const listed = (full: boolean) => long.value && !whole.value && !full ? props.rows.filter(row => largest.value.has(row)) : props.rows
</script>

<template>
  <FullCard v-slot="{ full, to, shown }" :name="name" :page="$t('insights')" :note="period">
    <section class="wt-card money-list" :class="tone">
      <header>
        <h2><button type="button" class="money-title" :class="state" :aria-pressed="pressed(state)" @click="$emit('all')">
          <span class="money-check" aria-hidden="true"><Check v-if="state === 'on'" /><Minus v-else-if="state === 'part'" /></span><span class="money-name">{{ title }}</span>
        </button></h2>
        <span v-if="shown" class="full-note">{{ shown }}</span>
        <RouterLink v-if="to" class="full-link" :to="to" :title="$t('fullScreen')" :aria-label="title + ': ' + $t('fullScreen')"><Maximize2 aria-hidden="true" /></RouterLink>
        <div v-if="groupings.length > 1" class="money-groups" role="group" :aria-label="title + ': ' + $t('groupBy')">
          <button v-for="{ id, label } in groupings" :key="id" type="button" :aria-pressed="grouping === id" @click="grouping = id">{{ label }}</button>
        </div>
      </header>
      <p v-if="!rows.length" class="money-none">{{ empty }}</p>
      <button v-for="row in listed(full)" :key="row.id" type="button" class="money-row" :class="row.state"
        :aria-pressed="pressed(row.state)" @click="$emit('toggle', row)">
        <span class="money-check" aria-hidden="true"><Check v-if="row.state === 'on'" /><Minus v-else-if="row.state === 'part'" /></span>
        <span class="money-name">{{ row.name }}</span>
        <span class="money-meter" aria-hidden="true"><i :style="{ width: Math.min(100, Math.max(0, (row.share ?? 0) * 100)) + '%' }" /></span>
        <span class="money-share">{{ row.share === null ? '' : formatShare(row.share) }}</span>
        <strong>{{ formatEur(row.total) }}</strong>
      </button>
      <p v-if="rows.length" class="money-total"><span>{{ $t('total') }} <small v-if="!full">{{ period }}</small></span><strong>{{ formatEur(total) }}</strong></p>
      <footer v-if="long && !full"><button type="button" :aria-expanded="whole" @click="whole = !whole">{{ whole ? $t('showFewer') : $t('showAllCount', { count: rows.length }) }}</button></footer>
    </section>
  </FullCard>
</template>

<style scoped>
.money-list { --tone: var(--chart-main); container-type: inline-size; padding: var(--panel-pad); font-size: .9rem; font-variant-numeric: tabular-nums; }
.money-list.out { --tone: var(--chart-out); }
.money-list.fund { --tone: var(--chart-fund); }
.money-list.blue { --tone: var(--chart-blue); }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .2rem 1rem; min-height: 2.5rem; margin-bottom: .6rem; }
.full-card > .money-list > header { margin-inline: -.5rem; padding-inline: .5rem; }
.money-title { display: flex; align-items: center; gap: .9rem; min-height: 2.75rem; margin: -.15rem -.5rem; padding-inline: .5rem; border-radius: var(--wt-radius); text-align: left; }
.money-title:hover { background: var(--wt-hover); }
.full-link { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; margin: 0 auto 0 -1.4rem; border-radius: 50%; }
.full-link :deep(svg) { margin: 0; }
.money-groups { display: flex; gap: .2rem; margin-inline: -.75rem; font-size: .84rem; }
.money-groups button { min-height: 2.5rem; padding-inline: .75rem; border-radius: var(--wt-radius); color: var(--wt-text-muted); font-weight: 560; }
.money-groups button:hover { background: var(--wt-hover); }
.money-groups button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); }
.money-row { display: grid; grid-template-columns: 1.1rem minmax(0, 1fr) 17cqi 3.2rem 7.6rem; gap: .9rem; align-items: center; width: calc(100% + 1rem); min-height: 3.1rem; margin-inline: -.5rem; padding: .4rem .5rem; border-top: 1px solid var(--wt-surface-border); color: var(--wt-text); text-align: left; }
.money-row:hover { background: var(--wt-hover); }
.money-row:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
.money-check { display: grid; place-items: center; width: 1.1rem; height: 1.1rem; border: 1px solid var(--wt-field-border); border-radius: .3rem; background: var(--wt-surface); }
:is(.on, .part) > .money-check { border-color: transparent; background: var(--wt-accent); color: var(--wt-bg); }
.money-check svg { width: .85rem; height: .85rem; stroke-width: 3; }
.money-name { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.full-card .money-row { grid-template-columns: 1.1rem minmax(0, 1fr) 38cqi 3.4rem 8rem; min-height: 3.5rem; font-size: 1rem; }
.money-share { color: var(--wt-text-muted); font-size: .82rem; text-align: right; }
strong { font-weight: 640; text-align: right; white-space: nowrap; }
.money-meter { height: .42rem; border-radius: 1rem; background: var(--wt-hover); overflow: hidden; }
.money-meter i { display: block; height: 100%; border-radius: inherit; background: var(--tone); }
.off { color: var(--wt-text-muted); }
.off > :is(strong, .money-name) { text-decoration: line-through; }
.money-total { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin-inline: -.5rem; padding: .9rem .5rem 0; border-top: 1px solid var(--wt-surface-border); font-weight: 600; }
small { margin-left: .35rem; color: var(--wt-text-muted); font-size: .82rem; font-weight: 450; }
.money-none { padding-block: 1.2rem; color: var(--wt-text-muted); }
footer { margin: .3rem 0 -.6rem; font-size: .84rem; }
footer button { min-height: 2.75rem; color: var(--wt-accent); font-weight: 600; }
footer button:hover { text-decoration: underline; }
@media (min-width: 950px) { .full-card .money-groups { margin-inline: 0; } }
@container (max-width: 34rem) {
  header { column-gap: .25rem; }
  .money-title { gap: .7rem; }
  .full-link { width: 2rem; margin-left: -.4rem; }
  .money-groups { margin-inline: -.45rem; }
  .money-groups button { padding-inline: .45rem; }
  .money-list .money-row { grid-template: 'check name amount' auto 'check meter share' auto / 1.1rem minmax(0, 1fr) auto; gap: .3rem .7rem; padding-block: .65rem; }
  .money-check { grid-area: check; }
  .money-name { grid-area: name; }
  .money-meter { grid-area: meter; }
  .money-share { grid-area: share; }
  .money-row strong { grid-area: amount; }
}
</style>
