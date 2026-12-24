<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronRight } from '@lucide/vue'
import ActionLink from '../../components/ui/ActionLink.vue'
import { formatEur, formatMonth, formatSignedEur, monthLabel } from '../../utils/format'
import { currentMonth } from '../../utils/budget'
import { revealElement } from '../../utils/reveal'
import ItemLines from './ItemLines.vue'
import { byYear, type ItemLine, type MonthRow } from './history'

const props = defineProps<{ rows: MonthRow[]; single?: boolean; debt?: boolean; line?: string; year?: string }>()
const emit = defineEmits<{ edit: [line: ItemLine, month: string] }>()
const open = defineModel<Set<string>>('open', { default: () => new Set() })
const today = currentMonth()
const list = ref<HTMLElement>()
const showPlanned = ref(false)
const planned = computed(() => !props.year || today.startsWith(props.year) ? props.rows.filter(row => row.month > today) : [])
const recorded = computed(() => props.rows.filter(row => row.month <= today && (!props.year || row.month.startsWith(props.year))))
const groups = computed(() => [
  ...(planned.value.length ? [{ year: '', amount: 0, change: null, rows: planned.value.slice().reverse() }] : []),
  ...byYear(recorded.value, !!props.line),
])
const size = (row: MonthRow) => Math.abs((props.line ? row.amount : row.change) ?? 0)
const largest = computed(() => {
  const sizes = (props.year ? recorded.value : props.rows).map(size).sort((a, b) => a - b)
  return sizes[Math.ceil(sizes.length * .95) - 1] || .01
})

watch(() => recorded.value[recorded.value.length - 1]?.month, (newest, before) => {
  if (newest && !props.year && (before || !open.value.size)) open.value = new Set([newest])
}, { immediate: true })

function tone(change: number | null) {
  if (!change) return ''
  return (change > 0) === !props.debt ? 'up' : 'down'
}
function toggle(month: string) {
  const next = new Set(open.value)
  if (!next.delete(month)) next.add(month)
  open.value = next
}
function control(row: MonthRow) {
  if (props.line) return { is: ActionLink, props: { to: { path: '/budget', query: { month: row.month, item: props.line } } } }
  if (!props.single) return { is: 'button', props: { type: 'button', 'aria-expanded': open.value.has(row.month), onClick: () => toggle(row.month) } }
  const line = row.changed[0] ?? row.unchanged[0]
  if (line.ended) return { is: 'div', props: {} }
  const label = tr('editAmountFor') + ' ' + line.item.name + ', ' + formatMonth(row.month)
  return { is: 'button', props: { type: 'button', 'aria-label': label, onClick: () => emit('edit', line, row.month) } }
}

async function reveal(month: string, block?: 'nearest') {
  const later = month > today
  const row = (later ? planned : recorded).value.filter(row => row.month <= month).pop()
  if (!row) return
  if (later) showPlanned.value = true
  if (!props.single) open.value = new Set(open.value).add(row.month)
  await nextTick()
  const element = list.value?.querySelector<HTMLElement>(`[data-month="${row.month}"]`)
  if (element) await revealElement(element, { focus: element.querySelector<HTMLElement>('.month-line'), block })
}
defineExpose({ reveal })
</script>

<template>
  <div ref="list" class="month-list">
    <section v-for="group in groups" :key="group.year" class="wt-card year" :class="{ single, income: line }">
      <header v-if="group.year">
        <h2>{{ group.year }}</h2>
        <span v-if="group.change !== null" class="change" :class="tone(group.change)">{{ group.change ? formatSignedEur(group.change) : formatEur(0) }}</span>
        <strong>{{ formatEur(group.amount) }}</strong>
      </header>
      <header v-else>
        <h2><button type="button" :aria-expanded="showPlanned" @click="showPlanned = !showPlanned"><ChevronRight />{{ $t('plannedLabel') }} <small>{{ group.rows.length }}</small></button></h2>
      </header>
      <template v-if="group.year || showPlanned">
        <article v-for="row in group.rows" :key="row.month" :data-month="row.month" class="month">
          <component :is="control(row).is" v-bind="control(row).props" class="month-line">
            <ChevronRight v-if="!single" aria-hidden="true" />
            <span class="name">{{ monthLabel(+row.month.slice(5), 'long') }} <small :class="{ 'sr-only': group.year }">{{ row.month.slice(0, 4) }}</small></span>
            <span class="track" :class="[tone(row.change), { whole: line, still: !size(row) }]" aria-hidden="true"><i v-if="size(row)" :class="{ cut: size(row) > largest }" :style="{ width: Math.min(1, size(row) / largest) * (line ? 100 : 50) + '%' }"></i></span>
            <span v-if="!line" class="change" :class="tone(row.change)">{{ row.change ? formatSignedEur(row.change) : '' }}</span>
            <strong>{{ formatEur(row.amount) }}</strong>
          </component>
          <div v-if="!single && open.has(row.month)" class="month-items">
            <ItemLines v-if="row.changed.length" :lines="row.changed" :month="row.month" @edit="$emit('edit', $event, row.month)" />
            <details v-if="row.unchanged.length">
              <summary><ChevronRight aria-hidden="true" />{{ $t('unchangedCount', { count: row.unchanged.length }) }}</summary>
              <ItemLines :lines="row.unchanged" :month="row.month" @edit="$emit('edit', $event, row.month)" />
            </details>
          </div>
        </article>
      </template>
    </section>
  </div>
</template>

<style scoped>
.month-list { display: grid; gap: var(--panel-gap); font-variant-numeric: tabular-nums; }
.year { min-width: 0; overflow: clip; }
header, .month-line { display: grid; grid-template-columns: 1.1rem minmax(0, .8fr) minmax(5rem, 1fr) 8.2rem 8.8rem; gap: .75rem; align-items: center; width: 100%; padding: .7rem 1.15rem; text-align: left; }
.single :is(header, .month-line) { grid-template-columns: minmax(0, .8fr) minmax(5rem, 1fr) 8.2rem 8.8rem; }
.income :is(header, .month-line) { grid-template-columns: minmax(0, .8fr) minmax(5rem, 1.5fr) 8.8rem; }
.income h2 { grid-column: 1/-2; }
header { padding-block: .85rem; }
h2 { grid-column: 1/-3; font: var(--display-weight) 1.2rem/1.3 var(--type); letter-spacing: -.025em; color: var(--wt-text); }
h2 button { display: flex; align-items: center; gap: .75rem; }
h2 small { padding: .15rem .6rem; border-radius: 1rem; font-size: .78rem; font-weight: 600; letter-spacing: 0; background: var(--wt-hover); color: var(--wt-accent); }
header strong { grid-column: -2/-1; font-size: 1.05rem; font-weight: 650; }
.month { border-top: 1px solid var(--wt-surface-border); }
.month-line { font-size: .92rem; color: var(--wt-text); }
.month-line:is(button, a):hover { background: var(--wt-hover); }
.month-line:focus-visible { outline-offset: -2px; }
.name { font-weight: 600; }
.name small { font-size: .82rem; font-weight: 500; color: var(--wt-text-muted); }
svg { width: 1rem; height: 1rem; color: var(--wt-text-muted); }
[aria-expanded=true] svg, details[open] summary svg { transform: rotate(90deg); }
strong { font-weight: 600; text-align: right; }
.change { text-align: right; font-size: .88rem; font-weight: 600; }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
.track { position: relative; height: .4rem; }
.track::before { content: ''; position: absolute; left: 50%; top: -.2rem; bottom: -.2rem; width: 1px; background: var(--wt-field-border); }
.track i { position: absolute; left: 50%; height: 100%; min-width: 3px; border-radius: 0 1rem 1rem 0; background: currentColor; }
.track.down i { left: auto; right: 50%; border-radius: 1rem 0 0 1rem; }
.track .cut { mask: linear-gradient(90deg, #000 60%, #0000); }
.track.down .cut { mask: linear-gradient(270deg, #000 60%, #0000); }
.track.whole::before { left: 0; }
.track.whole i { left: 0; background: var(--chart-main); }
.still { visibility: hidden; }
.month-items { padding-bottom: .5rem; }
summary { display: flex; align-items: center; gap: .5rem; width: fit-content; margin-left: 2.1rem; padding: .5rem; border-radius: var(--wt-radius); font-size: .84rem; font-weight: 600; color: var(--wt-text-muted); cursor: pointer; }
summary::-webkit-details-marker { display: none; }
summary:hover { color: var(--wt-accent); background: var(--wt-hover); }
@media (max-width: 640px) {
  header, .month-line { grid-template-columns: 1rem minmax(0, 1fr) auto; gap: .15rem .5rem; padding-inline: .85rem; }
  .single :is(header, .month-line) { grid-template-columns: minmax(0, 1fr) auto; }
  .income .track { grid-row: auto; grid-column: 1/-1; }
  h2 { grid-column: 1/-2; }
  header .change { grid-area: 2/1/3/-1; }
  .track { grid-row: 2; grid-column: -3/-2; }
  .still { display: none; }
  .month-line .change { grid-row: 2; grid-column: -2/-1; font-size: .8rem; }
  .month-line strong { grid-row: 1; grid-column: -2/-1; }
  summary { margin-left: .5rem; }
}
</style>
