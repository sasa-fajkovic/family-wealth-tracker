<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, shallowRef, useId } from 'vue'
import { ChevronDown, Plus, X } from '@lucide/vue'
import type { BudgetIcon, BudgetOccurrence, BudgetSection, BudgetState } from '../../types/budget'
import { categoryIcon, setCategoryIcon, type CategoryAction } from '../../utils/budgetCategories'
import type { useBudgetSheet } from '../../composables/useBudgetSheet'
import type { usePlanView } from '../plan'
import { budgetMoney, householdDetail, monthName } from '../../utils/budget'
import { formatDay } from '../../utils/format'
import { planColor } from '../planColors'
import IconPicker from '../../components/ui/IconPicker.vue'
import OccurrenceAmount from '../../components/budget/OccurrenceAmount.vue'
import Glyph from '../Glyph.vue'
import BudgetActions from './BudgetActions.vue'

const props = defineProps<{
  state: BudgetState
  groups: [string, BudgetOccurrence[]][]
  tone: BudgetSection
  display: ReturnType<typeof usePlanView>
  sheet: ReturnType<typeof useBudgetSheet>
  switching: boolean
  incomplete: boolean
  color: (name: string) => string
  isOpen: (name: string) => boolean
}>()
const emit = defineEmits<{
  reset: []
  toggle: [name: string]
  add: [name: string, rows: BudgetOccurrence[], event: Event]
  category: [action: CategoryAction]
  remove: [row: BudgetOccurrence]
  edit: [row: BudgetOccurrence, event: Event | HTMLElement]
}>()
const id = useId()
const { sum, weeklyCounts, monthlyAmount, saving, dirty, problem, conflict } = props.sheet
const { showGroup, match } = props.display
const disabled = computed(() => dirty.value || saving.value || props.switching)
const item = computed(() => props.tone === 'income' ? 'income' : 'expense')
const visible = computed(() => props.groups.flatMap(([name, rows], index) => {
  if (!showGroup(props.tone, name, rows)) return []
  return [{
    icon: categoryIcon(props.state.budget, props.tone, name),
    name, rows, key: id + '-' + index, color: props.color(name),
    receiptStatus: describeReceipts(rows),
    single: rows.length === 1 ? rows[0] : undefined,
    open: rows.length > 1 && props.isOpen(name),
    matches: match(name) ? rows : rows.filter(row => match(row.label)),
  }]
}))
const multipleOpen = computed(() => visible.value.filter(group => group.open).length > 1)
const picking = shallowRef<{ name: string; color: string; icon?: BudgetIcon; row?: BudgetOccurrence }>()

function describeReceipts(rows: BudgetOccurrence[]) {
  let pending = 0
  let received = 0
  for (const { link } of rows) {
    if (link?.kind !== 'income') continue
    if (link.receipt) received++
    else if (!link.archived) pending++
  }
  if (pending) return ' · ' + pending + ' ' + tr('toConfirm')
  if (!received) return ''
  return received === rows.length ? ' ' + tr('allReceived') : ' · ' + received + ' received'
}

function itemColor(row: BudgetOccurrence, tint: string) {
  return props.tone === 'income' ? tint : planColor(row.label, props.tone)
}

function openIcon(name: string, tint: string, row?: BudgetOccurrence) {
  picking.value = row
    ? { name: row.label, color: itemColor(row, tint), icon: row.icon, row }
    : { name, color: tint, icon: categoryIcon(props.state.budget, props.tone, name) }
}

function closeIcon() {
  if (saving.value) return
  picking.value = undefined
  if (problem.value || conflict.value) emit('reset')
}

async function chooseIcon(icon?: BudgetIcon) {
  if (!picking.value || disabled.value || conflict.value) return
  const { name, row } = picking.value
  const next = structuredClone(props.state)
  if (row) {
    const sources = row.source === 'one-off' ? next.budget.one_offs : next.budget.rules
    const source = sources.find(item => item.id === row.source_id)
    if (!source) {
      problem.value = tr('thisItemChangedReloadTheLatestBudget')
      conflict.value = true
      return
    }
    if (icon) source.icon = icon
    else delete source.icon
  } else {
    setCategoryIcon(next.budget, props.tone, name, icon)
  }
  await props.sheet.save(next)
  if (!problem.value) closeIcon()
}

function editLabel(row: BudgetOccurrence) {
  return tr('edit') + ' ' + row.label + (row.scheduled_month === row.month ? '' : ' from ' + monthName(row.scheduled_month))
}
function kind(row: BudgetOccurrence) {
  if (row.source === 'one-off') return 'One-off'
  if (row.source === 'override') return tr('thisMonth')
  return { income: tr('recurring'), fixed: tr('fixed'), flexible: tr('flexible') }[row.bucket]
}
function schedule(row: BudgetOccurrence) {
  const count = weeklyCounts.get(row.id)
  const parts = []
  if (count) {
    parts.push(count + (count === 1 ? ' payment' : ' payments'))
    if (!props.incomplete) parts.push(budgetMoney(monthlyAmount(row.id)) + ' total')
  } else if (row.date) {
    parts.push(formatDay(row.date) + (row.confidence === 'known' ? '' : ' (estimated)'))
  }
  if (row.scheduled_month !== row.month) parts.push(tr('from') + ' ' + monthName(row.scheduled_month))
  return parts.join(' · ')
}
function subtitle(name: string, row: BudgetOccurrence) {
  const same = name.toLocaleLowerCase() === row.label.toLocaleLowerCase()
  return [same ? row.link ? '' : kind(row) : row.label, householdDetail(row), schedule(row)].filter(Boolean).join(' · ')
}
</script>

<template>
  <div class="willow-cards" :class="{ lone: visible.length === 1, quartet: visible.length === 4 }" :style="{ '--count': Math.max(1, visible.length) }">
    <template v-for="{ name, rows, single, open, matches, key, icon, color: tint, receiptStatus } in visible" :key="name">
      <article :data-budget-category="name" tabindex="-1" :aria-labelledby="key" class="category" :class="{ open, single, rate: single && weeklyCounts.has(single.id) }"
        :style="{ '--tint': tint }" :data-occurrence-id="single?.id">
        <div class="heading">
          <button type="button" class="pick-icon" aria-haspopup="dialog" :aria-label="$t('changeCategoryIconFor') + ' ' + name"
            :title="$t('changeCategoryIcon')" :disabled="disabled" @click="openIcon(name, tint)">
            <Glyph :name="name" :icon="icon" :color="tint" :type="tone" />
          </button>
          <h3 :id="key">{{ name }}</h3>
          <button v-if="rows.length" class="add" type="button" :disabled="disabled" :aria-label="$t('add') + ' ' + item + ' to ' + name"
            :title="$t('add') + ' ' + item + ' to ' + name" :data-budget-opener="'add-' + tone + ':' + name" @click="emit('add', name, rows, $event)">
            <Plus :size="17" aria-hidden="true" />
          </button>
          <BudgetActions :category="name" :row="single" @icon="openIcon(name, tint, $event)" :disabled="disabled" @edit="(row, opener) => emit('edit', row, opener)"
            @remove="emit('remove', $event)" @category="emit('category', { kind: $event, name, section: tone, empty: !rows.length })" />
        </div>
        <template v-if="single">
          <OccurrenceAmount :row="single" :sheet="sheet" :switching="switching" />
          <span v-if="weeklyCounts.has(single.id)" class="rate-unit">{{ $t('perWeek') }}</span>
          <div class="subtitle">
            <button v-if="single.icon" type="button" class="pick-icon" aria-haspopup="dialog" :aria-label="$t('changeItemIconFor') + ' ' + single.label"
              :title="$t('changeItemIcon')" :disabled="disabled" @click="openIcon(name, tint, single)">
              <Glyph :name="single.label" :icon="single.icon" :type="tone" :color="itemColor(single, tint)" />
            </button>
            <button type="button" :aria-label="editLabel(single)" :title="$t('edit') + ' ' + single.label" :disabled="disabled"
              :data-budget-opener="single.id" @click="emit('edit', single, $event)">
              {{ subtitle(name, single) }}
            </button>
          </div>
        </template>
        <button v-else-if="rows.length" type="button" class="disclosure" :aria-expanded="open" :aria-controls="open ? key + '-items' : undefined"
          :aria-label="name + ', ' + rows.length + ' items' + receiptStatus" @click="emit('toggle', name)">
          <strong>{{ incomplete ? '—' : budgetMoney(sum(rows)) }}</strong>
          <span>{{ matches.length === rows.length ? rows.length : matches.length + ' of ' + rows.length }} {{ $t('itemsLabel') }}{{ receiptStatus }} <ChevronDown :size="15" aria-hidden="true" /></span>
        </button>
        <button v-else class="first" type="button" :disabled="disabled" :aria-label="$t('add') + ' ' + item + ' to ' + name"
          :data-budget-opener="'add-' + tone + ':' + name" @click="emit('add', name, rows, $event)">
          <Plus :size="16" aria-hidden="true" /> {{ $t('add') }} {{ item }}
        </button>
      </article>
      <section v-if="open" :id="key + '-items'" class="entries" :aria-labelledby="key" :style="{ '--tint': tint }">
        <div v-if="multipleOpen" class="group-label">
          {{ name }}
          <button type="button" :aria-label="$t('close') + ' ' + name" @click="emit('toggle', name)"><X :size="16" aria-hidden="true" /></button>
        </div>
        <div v-for="row in matches" :key="row.id" class="entry" :data-occurrence-id="row.id">
          <div class="entry-label">
            <button type="button" class="pick-icon" aria-haspopup="dialog" :aria-label="$t('changeItemIconFor') + ' ' + row.label"
              :title="$t('changeItemIcon')" :disabled="disabled" @click="openIcon(name, tint, row)">
              <Glyph :name="row.label" :icon="row.icon" :type="tone" :color="itemColor(row, tint)" />
            </button>
            <button type="button" class="entry-name" :disabled="disabled" :aria-label="editLabel(row)" :data-budget-opener="row.id"
              :title="$t('editNameCategoryOrSchedule')" @click="emit('edit', row, $event)">{{ row.label }}</button>
          </div>
          <span class="meta">
            <span>{{ row.link?.kind === 'debt' ? $t('paymentLabel') : kind(row) }}</span>
            <span>{{ [householdDetail(row), schedule(row)].filter(Boolean).join(' · ') }}</span>
          </span>
          <div class="value" :class="{ weekly: weeklyCounts.has(row.id) }">
            <OccurrenceAmount :row="row" :sheet="sheet" :switching="switching" />
            <small v-if="weeklyCounts.has(row.id)">{{ $t('perWeek') }}</small>
          </div>
          <BudgetActions :row="row" @icon="openIcon(name, tint, row)" :disabled="disabled" @edit="(entry, opener) => emit('edit', entry, opener)" @remove="emit('remove', $event)" />
        </div>
      </section>
    </template>
  </div>
  <IconPicker v-if="picking" :kind="picking.row ? 'item' : 'category'" :section="tone" :name="picking.name" :color="picking.color"
    :icon="picking.icon" :once="picking.row?.source === 'one-off'" :saving="saving" :conflict="conflict" :problem="problem"
    @close="closeIcon" @choose="chooseIcon" />
</template>

<style scoped>
.willow-cards {
  --columns: 1;
  --pad: 1rem;
  --tap: 2rem;
  display: grid;
  grid-template-columns: repeat(min(var(--columns), var(--count)), minmax(0, 1fr));
  grid-auto-flow: row dense;
  gap: .75rem;
  padding-top: .55rem;
}
@container (min-width: 33rem) {
  .willow-cards { --columns: 2; }
}
@container (50rem <= width < 67.25rem) {
  .willow-cards:not(.quartet) { --columns: 3; }
}
@container (min-width: 67.25rem) {
  .willow-cards { --columns: 4; }
}
.category, .entries {
  min-width: 0;
  background: var(--wt-surface);
  border-radius: 1.1rem;
  color: var(--wt-text);
  overflow-wrap: anywhere;
}
.category {
  --accent: color-mix(in srgb, var(--tint) 48%, var(--wt-text));
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto auto 1fr;
  padding: .8rem var(--pad) .75rem;
  background: color-mix(in srgb, var(--tint) 3%, var(--wt-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 13%, transparent);
}
.category:has(.disclosure:hover), .category.open {
  background: color-mix(in srgb, var(--tint) 9%, var(--wt-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 35%, transparent);
}
.category.open { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--tint) 70%, transparent); }
.heading, .entry-label, .group-label { display: flex; align-items: center; }
.pick-icon { display: grid; flex: none; place-items: center; position: relative; z-index: 1; border-radius: 50%; }
.pick-icon:enabled:is(:hover, :focus-visible) { outline: 2px solid var(--wt-accent); outline-offset: 2px; }
.pick-icon:enabled:is(:hover, :focus-visible) :deep(.house-glyph) { background: var(--wt-selected); color: var(--wt-accent); }
.heading { margin: -.15rem -.5rem .3rem 0; }
.heading h3 { flex: 1; margin: 0 .25rem 0 .55rem; font-size: .96rem; line-height: 1.2; font-weight: 630; letter-spacing: -.015em; }
.category .add, .willow-cards :deep(.more), .group-label button {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  flex: none;
  width: var(--tap);
  height: var(--tap);
  border-radius: 50%;
  color: var(--wt-text-muted);
}
.willow-cards :is(.add, .group-label button):enabled:hover, .willow-cards :deep(.more:is(:enabled:hover, [aria-expanded=true])) {
  color: var(--wt-accent);
  background: var(--wt-selected);
}
.willow-cards :deep(:is(.add, .first, .more):disabled) { opacity: .55; }
.disclosure { display: grid; align-content: start; text-align: left; }
.disclosure::after { content: ''; position: absolute; inset: 0; border-radius: 1.1rem; }
.category:has(.disclosure:focus-visible) { outline: 2px solid var(--wt-accent); outline-offset: 2px; }
.category .disclosure:focus-visible { outline: 0; }
.disclosure strong, .single :deep(.cell) {
  display: flex;
  align-items: center;
  min-height: 2.45rem;
  font: 645 1.43rem/1.2 var(--type);
  font-variant-numeric: tabular-nums;
  letter-spacing: -.035em;
}
.disclosure span, .subtitle {
  font-size: .81rem;
  font-weight: 500;
  color: var(--wt-text-muted);
  min-height: 1.65rem;
  text-align: left;
}
.disclosure span { display: flex; align-items: center; gap: .28rem; color: var(--accent); }
.open .disclosure svg { transform: rotate(180deg); }
.subtitle { align-self: start; display: flex; align-items: center; gap: .45rem; }
.subtitle button { min-height: 1.65rem; text-align: left; }
.subtitle :deep(.house-glyph) { width: 1.6rem; height: 1.6rem; }
.subtitle :deep(svg) { width: .98rem; height: .98rem; }
.rate { grid-template-columns: minmax(0,1fr) auto; }
.rate .heading, .rate .subtitle { grid-column: 1 / -1; }
.rate-unit { align-self: center; margin-left: .5rem; color: var(--wt-text-muted); font-size: .82rem; }
.first { display: flex; justify-content: center; align-items: center; gap: .35rem; min-height: 2.65rem; align-self: center; grid-row: span 2; border-radius: .7rem; font-weight: 600; font-size: .9rem; color: var(--wt-accent); background: var(--wt-selected); }
.first:enabled:hover { background: var(--wt-action); color: var(--wt-on-action); }
.entries { grid-column: 1 / -1; padding: .3rem var(--pad); }
.group-label { gap: .5rem; min-height: 2.6rem; font-size: .87rem; font-weight: 650; }
.group-label::before { content: ''; width: .55rem; height: .55rem; border-radius: 50%; background: var(--tint); }
.group-label button { margin-left: auto; }
.entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 7rem minmax(9rem, 23%) 9.5rem auto;
  align-items: center;
  column-gap: .85rem;
  min-height: 3.25rem;
  padding-block: .35rem;
}
.entry + .entry { border-top: 1px solid var(--wt-surface-border); }
.entry:has(:focus-visible) .entry-name, .entry:hover .entry-name { color: var(--wt-accent); }
.entry-label { gap: .65rem; min-width: 0; }
.entry-name { min-height: 2.25rem; width: fit-content; max-width: 100%; text-align: left; font-size: .93rem; font-weight: 560; }
.subtitle button:enabled:hover, .entry-name:enabled:hover { color: var(--wt-accent); text-decoration: underline; text-underline-offset: .18rem; }
.meta, .value small { color: var(--wt-text-muted); font-size: .82rem; }
.meta, .value { display: contents; }
.value small { grid-column: 4; text-align: right; padding-right: .4rem; margin-top: -.25rem; }
.entry :deep(.more) { grid-row: 1; grid-column: -2; }
.willow-cards :deep(.cell) {
  width: 100%;
  border-radius: .5rem;
  background: transparent;
  cursor: text;
}
.entry :deep(.cell) { font-size: 1rem; font-weight: 620; font-variant-numeric: tabular-nums; background: var(--paper); }
.single :deep(.receipt-cell) { justify-items: start; text-align: left; padding: .35rem .5rem; margin-block: .2rem; }
.single :deep(.receipt-cell strong) { font: 645 1.43rem/1.2 var(--type); letter-spacing: -.035em; }
.single :deep(.cell) { text-align: left; margin-left: -.3rem; }
.single :deep(.cell span), .single :deep(.cell input) { padding: .15rem .3rem; letter-spacing: inherit; text-align: left; }
.single :deep(.cell span) { text-decoration: underline dotted color-mix(in srgb, var(--wt-text) 26%, transparent) 1px; text-underline-offset: .2em; }
.willow-cards :deep(.cell:is(:hover, .changed)) { color: var(--wt-accent); background: var(--wt-selected); }
.willow-cards :deep(.scope) { grid-column: 1 / -1; padding: 0; max-width: 100%; justify-self: end; }
.single :deep(.scope) { justify-self: start; }
.single :deep(.scope .p-togglebutton) { flex-shrink: 1; font-size: .78rem; min-height: 2.15rem; }
.single :deep(.p-togglebutton-content) { padding-inline: .5rem; white-space: normal; }
@container (min-width: 45rem) {
  .lone .category {
    grid-template-columns: auto minmax(0, 1.15fr) minmax(0, 1fr) minmax(9rem, 19%) auto auto auto;
    grid-template-rows: auto;
    align-items: center;
    padding-block: .6rem;
  }
  .lone .heading { display: contents; }
  .lone .heading h3 { margin-right: .8rem; }
  .lone .heading .add { grid-area: 1 / 6; margin-left: .5rem; }
  .lone .heading :deep(.more) { grid-area: 1 / 7; }
  .lone .category .subtitle { grid-area: 1 / 3; align-self: center; }
  .lone .single :deep(.receipt-cell) { grid-area: 1 / 4; justify-items: end; text-align: right; }
  .lone .single :deep(.cell) { display: grid; grid-area: 1 / 4; text-align: right; margin: 0; }
  .lone .single :deep(.cell input), .lone .single :deep(.cell span) { text-align: right; }
  .lone .single :deep(.scope) { justify-self: end; }
  .lone .rate-unit { grid-area: 1 / 5; margin-left: .2rem; }
  .lone .disclosure { grid-area: 1 / 3 / 2 / 6; display: flex; flex-direction: row-reverse; justify-content: space-between; gap: .5rem; }
  .lone .first { grid-area: 1 / 4 / 2 / 7; margin-right: .5rem; }
}
@container (max-width: 48rem) {
  .entry { grid-template-columns: auto minmax(0, 1fr) 7.5rem auto; column-gap: .5rem; padding-block: .55rem; }
  .entry-label { display: contents; }
  .entry-label .pick-icon { grid-area: 1 / 1 / span 2; }
  .entry-name { grid-area: 1 / 2; min-height: 1.5rem; }
  .entry :deep(.cell), .entry :deep(.receipt-cell) { grid-area: 1 / 3 / span 2; align-self: center; }
  .entry:has(.weekly) :deep(.cell) { grid-row: 1; }
  .entry :deep(.more) { grid-row: 1 / span 2; }
  .value small { grid-area: 2 / 3; }
  .meta { grid-area: 2 / 2; display: block; font-size: .78rem; }
  .meta span + span:not(:empty)::before { content: ' · '; }
}
@container (max-width: 33rem) {
  .willow-cards { --pad: .8rem; --tap: 2.65rem; gap: .55rem; }
  .heading { margin-top: -.4rem; margin-bottom: 0; }
  .entry { grid-template-columns: auto minmax(0, 1fr) 6.6rem auto; column-gap: .2rem; }
  .entries { padding-right: .4rem; }
  .entry-label .pick-icon { margin-right: .25rem; }
  .entry-label :deep(.house-glyph) { width: 2.1rem; height: 2.1rem; }
  .entry-label :deep(svg) { width: 1.2rem; height: 1.2rem; }
  .entry-name { font-size: .875rem; }
}
@container (max-width: 21.75rem) {
  .entry { grid-template-columns: auto minmax(0, 1fr) 6.6rem auto; row-gap: .25rem; }
  .entry-name { grid-column: 2 / span 2; }
  .entry-label .pick-icon { grid-row: 1; }
  .meta { grid-column: 1 / span 2; }
  .entry :deep(.cell), .entry :deep(.receipt-cell), .entry:has(.weekly) :deep(.cell) { grid-row: 2; }
  .value small { grid-row: 3; }
}
@media (pointer: coarse) {
  .willow-cards { --tap: 2.75rem; }
  .subtitle, .entry-name { min-height: 2rem; }
}
</style>
