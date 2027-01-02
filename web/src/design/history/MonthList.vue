<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronRight } from '@lucide/vue'
import ActionLink from '../../components/ui/ActionLink.vue'
import { formatEur, formatMonth, formatSignedEur, monthLabel } from '../../utils/format'
import { goToElement, revealElement } from '../../utils/reveal'
import ItemLines from './ItemLines.vue'
import { byYear, type ItemLine, type MonthRow } from './history'

const props = defineProps<{ rows: MonthRow[]; single?: boolean; debt?: boolean; line?: string; year?: string }>()
const emit = defineEmits<{ edit: [line: ItemLine, month: string] }>()
const open = defineModel<Set<string>>('open', { default: () => new Set() })
const list = ref<HTMLElement>()
const shown = computed(() => props.year ? props.rows.filter(row => row.month.startsWith(props.year!)) : props.rows)
const groups = computed(() => byYear(shown.value, !!props.line))

watch(() => shown.value[shown.value.length - 1]?.month, (newest, before) => {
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
  if (row.open) return { is: 'button', props: { type: 'button', 'aria-haspopup': 'dialog', onClick: (event: Event) => row.open!(event.currentTarget as HTMLElement) } }
  if (props.line) return { is: ActionLink, props: { to: { path: '/budget', query: { month: row.month, item: props.line } } } }
  if (!props.single) return { is: 'button', props: { type: 'button', 'aria-expanded': open.value.has(row.month), onClick: () => toggle(row.month) } }
  const [line] = row.lines
  if (line.ended) return { is: 'div', props: {} }
  const label = tr('editAmountFor') + ' ' + line.item.name + ', ' + formatMonth(row.month)
  return { is: 'button', props: { type: 'button', 'aria-label': label, onClick: () => emit('edit', line, row.month) } }
}

async function reveal(month: string, block?: 'nearest') {
  const row = shown.value.filter(row => row.month <= month).pop()
  if (!row) return
  if (!props.single) open.value = new Set(open.value).add(row.month)
  await nextTick()
  const element = list.value?.querySelector<HTMLElement>(`[data-month="${row.month}"]`)
  if (element) await (props.single ? revealElement : goToElement)(element, { focus: row.month === month ? element.querySelector<HTMLElement>('.month-line') : null, block })
}
defineExpose({ reveal })
</script>

<template>
  <div ref="list" class="month-list">
    <section v-for="group in groups" :key="group.year" class="wt-card year" :class="{ single, income: line }">
      <header>
        <h2>{{ group.year }}</h2>
        <span v-if="group.change !== null" class="change" :class="tone(group.change)">{{ group.change ? formatSignedEur(group.change) : formatEur(0) }}</span>
        <strong>{{ formatEur(group.amount) }}</strong>
      </header>
      <article v-for="row in group.rows" :key="row.id ?? row.month" :data-month="row.month" class="month">
        <component :is="control(row).is" v-bind="control(row).props" class="month-line">
          <ChevronRight v-if="!single" aria-hidden="true" />
          <span class="name">
            <template v-if="row.name">{{ row.name }}</template>
            <template v-else>{{ monthLabel(+row.month.slice(5), 'long') }} <small class="sr-only">{{ row.month.slice(0, 4) }}</small></template>
            <i v-if="row.tag" class="tag">{{ row.tag }}</i>
            <small v-if="row.text" class="text">{{ row.text }}</small>
            <small v-if="row.note" class="text note-text">{{ row.note }}</small>
          </span>
          <span v-if="!line" class="change" :class="tone(row.change)">{{ row.change ? formatSignedEur(row.change) : '' }}</span>
          <strong>{{ formatEur(row.amount) }}</strong>
        </component>
        <ItemLines v-if="!single && open.has(row.month)" class="month-items" :lines="row.lines" :month="row.month" @edit="$emit('edit', $event, row.month)" />
      </article>
    </section>
  </div>
</template>

<style scoped>
.month-list { display: grid; gap: var(--panel-gap); font-variant-numeric: tabular-nums; }
.year { min-width: 0; overflow: clip; }
header, .month-line { display: grid; grid-template-columns: 1.1rem minmax(0, 1fr) 8.2rem 8.8rem; gap: .75rem; align-items: center; width: 100%; padding: .7rem 1.15rem; text-align: left; }
.single :is(header, .month-line) { grid-template-columns: minmax(0, 1fr) 8.2rem 8.8rem; }
.single.income :is(header, .month-line) { grid-template-columns: minmax(0, 1fr) 8.8rem; }
.income h2 { grid-column: 1/-2; }
header { padding-block: .85rem; }
h2 { grid-column: 1/-3; font: var(--display-weight) 1.2rem/1.3 var(--type); letter-spacing: -.025em; color: var(--wt-text); }
header strong { grid-column: -2/-1; font-size: 1.05rem; font-weight: 650; }
.month { border-top: 1px solid var(--wt-surface-border); }
.month-line { font-size: .92rem; color: var(--wt-text); }
.month-line:is(button, a):hover { background: var(--wt-hover); }
.month-line:focus-visible { outline-offset: -2px; }
.name { font-weight: 600; }
.tag { margin-left: .3rem; padding: .1rem .5rem; border-radius: 1rem; background: var(--wt-surface-border); color: var(--wt-control-text); font-size: .74rem; font-style: normal; white-space: nowrap; }
.name small { font-size: .82rem; font-weight: 500; color: var(--wt-text-muted); }
svg { width: 1rem; height: 1rem; color: var(--wt-text-muted); }
[aria-expanded=true] svg { transform: rotate(90deg); }
strong { font-weight: 600; text-align: right; }
.change { text-align: right; font-size: .88rem; font-weight: 600; }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
.name .text { display: block; overflow-wrap: anywhere; line-height: 1.35; }
.month-items { padding-bottom: .5rem; }
@media (max-width: 640px) {
  header, .month-line { grid-template-columns: 1rem minmax(0, 1fr) auto; gap: .15rem .5rem; padding-inline: .85rem; }
  .single :is(header, .month-line) { grid-template-columns: minmax(0, 1fr) auto; }
  h2 { grid-column: 1/-2; }
  header .change { grid-area: 2/1/3/-1; }
  .month-line > :is(svg, .name) { grid-row: 1/3; }
  .income .month-line > .name { grid-row: 1; }
  .single .month-line > .change { align-self: start; }
  .month-line .change { grid-row: 2; grid-column: -2/-1; font-size: .8rem; }
  .month-line strong { grid-row: 1; grid-column: -2/-1; }
}
</style>
