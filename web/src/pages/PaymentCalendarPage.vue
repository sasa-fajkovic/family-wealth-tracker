<script lang="ts">
const agenda = ref(false)
</script>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CalendarDays, List, Plus } from '@lucide/vue'
import Button from 'primevue/button'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import CalendarMap from '../components/budget/CalendarMap.vue'
import CalendarPayment from '../components/budget/CalendarPayment.vue'
import EmptyMonth from '../components/budget/EmptyMonth.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { expectedIn, isEmptyMonth, useBudgetMonth } from '../composables/useBudgetMonth'
import { useCalendarCapacity } from '../composables/useCalendarCapacity'
import { useQuery } from '../composables/useQuery'
import { costLine, expectedLines, incomeLine, linePage, wealthLine, type PlanLine } from '../design/plan'
import { locale } from '../i18n'
import { monthName, today as currentDay } from '../utils/budget'
import { formatDay } from '../utils/format'
import { revealElement } from '../utils/reveal'

const { show } = useActionDialog()
const route = useRoute()
const router = useRouter()
const { month, selectMonth, data, switching, error, reload } = useBudgetMonth()
const empty = computed(() => !!data.value && isEmptyMonth(data.value))
const expected = computed(() => data.value && expectedIn(data.value))
const lines = computed<PlanLine[]>(() => {
  if (!data.value) return []
  const { month, income, costs, wealth } = data.value
  return [
    ...income.map(row => incomeLine(row)), ...costs.map(row => costLine(row, month)), ...wealth.map(row => wealthLine(row)),
    ...expected.value ? Object.values(expectedLines(expected.value, month)).flat() : [],
  ]
})
const shown = computed(() => data.value?.month ?? month.value)
const today = currentDay()
const expanded = reactive(new Set<string>())
const asked = useQuery()('day')
const selected = computed({
  get: () => asked.value === 'undated' || asked.value?.startsWith(shown.value + '-') ? asked.value : '',
  set: chosen => { if (chosen || asked.value) asked.value = chosen || null },
})
watch(agenda, () => { selected.value = '' })
watch(shown, () => {
  expanded.clear()
  if (!asked.value?.startsWith(shown.value + '-')) selected.value = ''
})
watch(lines, (rows, before) => {
  const chosen = (row: PlanLine) => (row.date ?? 'undated') === selected.value
  if (!rows.some(row => row.date)) agenda.value = false
  if (before.some(chosen) && !rows.some(chosen)) selected.value = ''
})
function add(day: number, opener: HTMLElement) {
  show({ kind: 'budget', month: shown.value, form: 'cost', day }, opener)
}
function toggle(key: string) {
  if (expanded.has(key)) expanded.delete(key)
  else expanded.add(key)
}
const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
const weekdayNames = Array.from({ length: 7 }, (_, index) => weekday.format(Date.UTC(2024, 0, index + 1)))
const days = computed(() => {
  const first = new Date(shown.value + '-01T00:00:00Z')
  const last = new Date(first)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  const byDate = new Map<string, PlanLine[]>()
  for (const row of lines.value) {
    if (!row.date) continue
    const entries = byDate.get(row.date) ?? []
    entries.push(row)
    byDate.set(row.date, entries)
  }
  return Array.from({ length: last.getUTCDate() }, (_, offset) => {
    const number = offset + 1
    const iso = `${shown.value}-${String(number).padStart(2, '0')}`
    return { number, iso, title: formatDay(iso, true), rows: byDate.get(iso) ?? [] }
  })
})
const leadingDays = computed(() => (new Date(shown.value + '-01T00:00:00Z').getUTCDay() + 6) % 7)
const trailingDays = computed(() => (7 - (leadingDays.value + days.value.length) % 7) % 7)
const undated = computed(() => lines.value.filter(row => row.date === null))
const hasDated = computed(() => days.value.some(day => day.rows.length))

const grid = ref<HTMLElement>()
const demand = computed(() => {
  const offset = leadingDays.value
  const weeks = Array<number>(Math.ceil((offset + days.value.length) / 7)).fill(0)
  for (const day of days.value) {
    const index = Math.floor((offset + day.number - 1) / 7)
    weeks[index] = Math.max(weeks[index], day.rows.length)
  }
  return weeks
})
const capacity = useCalendarCapacity(grid, demand, 6)
function visible(day: number) {
  return capacity.value[Math.floor((leadingDays.value + day - 1) / 7)] || 2
}
async function reveal(key: string) {
  await new Promise(requestAnimationFrame)
  const element = document.querySelector<HTMLElement>(`.calendar-payment[data-line="${CSS.escape(key)}"]`)
  if (!element) return
  if (!element.offsetParent) expanded.add(lines.value.find(row => row.key === key)?.date ?? 'undated')
  await revealElement(element, { block: 'center' })
}
watch([() => route.query.focus, () => !!data.value && !switching.value], ([focus, ready]) => {
  if (!ready || typeof focus !== 'string') return
  void router.replace({ query: { month: month.value } })
  void reveal(focus)
}, { immediate: true, flush: 'post' })
</script>

<template>
  <BudgetLayout :class="{ 'full-calendar': !agenda && (!data || lines.length) }" :month="month" :switching="switching" :data="data" @select="selectMonth">
    <template v-if="hasDated" #tools>
      <button type="button" class="calendar-view" :aria-pressed="agenda" :aria-label="$t('agendaView')" :title="agenda ? $t('showCalendar') : $t('showAllNamesInAList')"
        @click="agenda = !agenda">
        <component :is="agenda ? CalendarDays : List" :size="17" aria-hidden="true" />
        <span>{{ agenda ? $t('grid') : $t('agenda') }}</span>
      </button>
    </template>
    <div class="wide-field">
      <p v-if="error" role="alert" class="plan-error">{{ error }} <Button :label="$t('retry')" text @click="reload" /></p>
      <p v-if="!data && !error" role="status">{{ $t('loadingCalendar') }}</p>
      <EmptyMonth v-if="data && empty" brief :data="data" />
      <template v-if="data && (!empty || lines.length)">
        <p v-if="!hasDated" class="calendar-note" role="status">{{ $t('noPaymentsHaveADateThisMonth') }}</p>
        <div class="calendar-frame" :class="{ 'agenda-frame': agenda }">
          <CalendarMap v-model="selected" :class="{ 'beside-agenda': agenda }" :days="days" :leading="leadingDays" :weekdays="weekdayNames"
            :today="today" :unscheduled="undated.length" />
          <section class="month-calendar" :class="{ 'as-agenda': agenda }" aria-labelledby="calendar-title">
            <h2 id="calendar-title" class="sr-only">{{ $t('paymentsIn', { month: monthName(shown) }) }}</h2>
            <div class="weekday-labels" aria-hidden="true">
              <span v-for="name in weekdayNames" :key="name">{{ name }}</span>
            </div>
            <div ref="grid" class="calendar-days">
              <div v-for="n in leadingDays" :key="'before-' + n" class="outside-month" aria-hidden="true" />
              <div v-for="day in days" :key="day.iso" class="calendar-day" :class="{ 'empty-day': !day.rows.length && selected !== day.iso, 'other-date': selected && selected !== day.iso, 'is-today': today === day.iso }"
                :data-date="day.iso">
                <div class="day-header">
                  <h3 class="day-heading" :aria-label="day.title">
                    <button class="calendar-add" type="button" :disabled="!!expected" :aria-label="expected ? undefined : $t('addCostOn', { day: day.title })" :title="expected ? undefined : $t('addCostOn', { day: day.title })" @click="add(day.number, $event.currentTarget as HTMLElement)">
                      <time :datetime="day.iso"><span class="desktop-number">{{ day.number }}</span><span class="agenda-date">{{ day.title }}</span></time>
                      <span v-if="day.iso === today" class="day-now">{{ $t('todayLabel') }}</span>
                      <Plus v-if="!expected" :size="14" aria-hidden="true" />
                    </button>
                  </h3>
                  <button v-if="day.rows.length > visible(day.number)" type="button" class="expand-day" :aria-expanded="expanded.has(day.iso)" @click="toggle(day.iso)">
                    {{ expanded.has(day.iso) ? $t('showFewer') : `+${day.rows.length - visible(day.number)} ${$t('more')}` }}<span class="sr-only"> {{ $t('paymentsOn') }} {{ day.title }}</span>
                  </button>
                </div>
                <div class="day-payments">
                  <CalendarPayment v-for="(row, index) in day.rows" :key="row.key" :line="row" :to="linePage(row, shown, 'calendar')" :expanded="agenda || expanded.has(day.iso)"
                    :class="{ 'extra-payment': index >= visible(day.number) && !expanded.has(day.iso) }" />
                  <p v-if="!day.rows.length && selected === day.iso" class="free-day">{{ $t('nothingOnThisDay') }}</p>
                </div>
              </div>
              <div v-for="n in trailingDays" :key="'after-' + n" class="outside-month" aria-hidden="true" />
            </div>
          </section>
          <section v-if="undated.length" class="unscheduled wt-card" :class="{ 'other-date': selected && selected !== 'undated', 'show-all': agenda, 'only-unscheduled': selected === 'undated' }" aria-labelledby="no-day-title">
            <h2 id="no-day-title">{{ $t('noDay') }}</h2>
            <div class="undated-payments">
              <CalendarPayment v-for="(row, index) in undated" :key="row.key" :line="row" :to="linePage(row, shown, 'calendar')" :expanded="agenda || expanded.has('undated')"
                :class="{ 'extra-payment': index >= 4 && !expanded.has('undated') }" />
            </div>
            <button v-if="undated.length > 4 && !agenda" type="button" class="expand-day" :aria-expanded="expanded.has('undated')" @click="toggle('undated')">
              {{ expanded.has('undated') ? $t('showFewer') : `+${undated.length - 4} ${$t('more')}` }}<span class="sr-only"> {{ $t('noDay') }}</span>
            </button>
          </section>
        </div>
      </template>
    </div>
  </BudgetLayout>
</template>

<style scoped>
.calendar-frame { display: contents; }
.calendar-view { display: flex; gap: .45rem; align-items: center; justify-content: center; padding-inline: .9rem; min-height: 2.5rem; font-size: .85rem; font-weight: 600; border: 1px solid var(--wt-surface-border); background: var(--wt-surface); border-radius: var(--wt-radius); }
.calendar-view:hover, .calendar-view[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); }
.weekday-labels, .calendar-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; }
.weekday-labels { font-size: .75rem; font-weight: 600; margin-bottom: 1px; }
.weekday-labels span { background: var(--wt-surface); padding: .4rem .75rem; color: var(--wt-text-muted); }
.calendar-day { display: flex; flex-direction: column; min-width: 0; background: var(--wt-surface); }
.day-header { display: flex; justify-content: space-between; align-items: center; }
.day-heading { margin: 0; padding-inline: .25rem; font-size: .8125rem; font-weight: 600; }
.expand-day { border-radius: var(--wt-radius); min-height: 1.5rem; padding-inline: .25rem; color: var(--wt-accent); font-size: .75rem; font-weight: 600; }
.expand-day:hover { background: var(--wt-hover); }
.expand-day:focus-visible { outline-offset: -2px; }
.outside-month { background: var(--wt-bg); }
.calendar-note { margin-bottom: .5rem; color: var(--wt-text-muted); font-size: .86rem; }
.empty-month, .copy-note { margin-bottom: var(--budget-gap); }
.unscheduled { display: grid; gap: .75rem; margin-top: var(--budget-gap); padding: .75rem; }
.unscheduled h2 { font-size: .875rem; font-weight: 650; }
.undated-payments { display: grid; grid-template-columns: repeat(auto-fill,minmax(min(12rem,100%),1fr)); gap: 0 .5rem; }
.agenda-date { display: none; }
.day-payments { display: contents; }
.free-day { padding: .35rem .5rem; color: var(--wt-text-muted); font-size: .86rem; }
@media (min-width: 768px) {
  .full-calendar .wide-field { display: flex; flex-direction: column; padding-bottom: calc(var(--wt-bottom-bar) + var(--panel-gap)); }
  .full-calendar .calendar-frame { flex: 1; display: flex; flex-direction: column; overflow: clip; border: 1px solid var(--wt-surface-border); border-radius: var(--card-radius); box-shadow: var(--shadow); }
  .month-calendar:not(.as-agenda) { flex: 1; display: flex; flex-direction: column; background: var(--wt-surface-border); }
  .month-calendar:not(.as-agenda) .calendar-days { flex: 1; }
  .calendar-day { min-height: clamp(4rem, 9.5svh, 5.5rem); padding: 0 .25rem .125rem; --payment-height: 1.375rem; }
  .day-header, .day-header .expand-day { min-height: 1.25rem; }
  .month-calendar:not(.as-agenda) :is(.extra-payment, .free-day), .unscheduled:not(.show-all) .extra-payment { display: none; }
  .as-agenda :is(.empty-day, .weekday-labels, .expand-day, .desktop-number, .outside-month) { display: none; }
  .as-agenda .calendar-days { display: flex; flex-direction: column; gap: .55rem; }
  .as-agenda .calendar-days .calendar-day:not(.empty-day) {
    display: grid;
    grid-template-columns: 8rem minmax(0,1fr);
    align-items: start;
    gap: .35rem;
    border: 1px solid var(--wt-surface-border);
    border-radius: var(--card-radius);
    padding: .5rem;
    background: var(--wt-surface);
    min-height: 0;
  }
  .as-agenda .day-payments { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr)); gap: .35rem; }
  .as-agenda .agenda-date { display: inline; }
  .as-agenda .free-day { align-self: center; }
  .as-agenda .calendar-add { min-height: 2rem; padding-inline: .5rem; }
  .as-agenda .calendar-day :deep(.calendar-payment) { min-height: 2.25rem; padding-block: .35rem; }
  .unscheduled { grid-template-columns: auto 1fr auto; align-items: center; padding: .25rem .5rem; }
  .full-calendar .unscheduled.wt-card { z-index: 2; margin: 0; padding: .5rem .8rem; border-width: 1px 0 0; border-radius: 0; box-shadow: none; }
}
@media (min-width: 768px) and (min-height: 600px) {
  .full-calendar .unscheduled:not(:has([aria-expanded=true])) { position: sticky; bottom: var(--wt-bottom-bar); }
}
@media (min-width: 768px) and (max-height: 660px) {
  .full-calendar .unscheduled.wt-card { padding-block: .3rem; }
  .weekday-labels span, .unscheduled { padding-block: .125rem; }
  .calendar-day { --payment-height: 1.25rem; }
}
@media (max-width: 767px) {
  .calendar-view, .calendar-day.other-date, .unscheduled.other-date { display: none; }
  .weekday-labels, .desktop-number, .empty-day, .outside-month, .expand-day { display: none; }
  .agenda-date { display: inline; }
  .calendar-days { display: flex; flex-direction: column; gap: .65rem; }
  .calendar-day:not(.empty-day) { border: 1px solid var(--wt-surface-border); border-radius: .5rem; min-height: 0; padding: .6rem; }
  .day-heading { padding: .1rem .15rem .3rem; font-size: .95rem; }
}
</style>
