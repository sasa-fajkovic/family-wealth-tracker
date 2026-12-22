<script setup lang="ts">
import { tr } from '../i18n'
import { computed, reactive, ref, watch } from 'vue'
import Button from 'primevue/button'
import BudgetEditor from '../components/budget/BudgetEditor.vue'
import CalendarMap from '../components/budget/CalendarMap.vue'
import CalendarPayment from '../components/budget/CalendarPayment.vue'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import { useBudgetMonth } from '../composables/useBudgetMonth'
import type { BudgetOccurrence } from '../types/budget'
import { useCalendarCapacity } from '../composables/useCalendarCapacity'
import { CalendarDays, List, Plus } from '@lucide/vue'
import { currentMonth, monthName } from '../utils/budget'
import { useActionDialog } from '../composables/useActionDialog'
import { formatDay, formatShortMonth } from '../utils/format'

const { open } = useActionDialog()
const { month, copyFrom, requestedMonth, switching, selectMonth, data, state, target, openEditor, error, reload } = useBudgetMonth()
const today = currentMonth() + '-' + String(new Date().getDate()).padStart(2, '0')
const expanded = reactive(new Set<string>())
const selected = ref('')
const agenda = ref(false)
watch(agenda, () => { selected.value = '' })
watch(month, () => {
  expanded.clear()
  selected.value = ''
})
watch(data, value => {
  if (value && !value.occurrences.some(row => row.date)) agenda.value = false
  if (value && !value.occurrences.some(row => (row.date ?? 'undated') === selected.value)) selected.value = ''
})
function add(day: number, event: Event) {
  openEditor({ kind: 'new-rule', month: month.value, day }, event)
}
function toggle(key: string) {
  if (expanded.has(key)) expanded.delete(key)
  else expanded.add(key)
}
const weekdayNames = [tr('monday'), tr('tuesday'), tr('wednesday'), tr('thursday'), tr('friday'), tr('saturday'), tr('sunday')]
const days = computed(() => {
  const first = new Date(month.value + '-01T00:00:00Z')
  const last = new Date(first)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  const byDate = new Map<string, BudgetOccurrence[]>()
  for (const row of data.value?.occurrences ?? []) {
    if (!row.date) continue
    const entries = byDate.get(row.date) ?? []
    entries.push(row)
    byDate.set(row.date, entries)
  }
  return Array.from({ length: last.getUTCDate() }, (_, offset) => {
    const number = offset + 1
    const iso = `${month.value}-${String(number).padStart(2, '0')}`
    return { number, iso, title: formatDay(iso, true), rows: byDate.get(iso) ?? [] }
  })
})
const leadingDays = computed(() => (new Date(month.value + '-01T00:00:00Z').getUTCDay() + 6) % 7)
const trailingDays = computed(() => (7 - (leadingDays.value + days.value.length) % 7) % 7)
const undated = computed(() => data.value?.occurrences.filter(row => row.date === null) ?? [])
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
</script>

<template>
  <BudgetLayout :month="requestedMonth" :switching="switching" :can-add="!!data" @select="selectMonth" @open="openEditor">
    <template #month-actions>
      <Button v-if="!hasDated && copyFrom && data" text size="small" :disabled="switching"
        :label="$t('copyFrom') + ' ' + formatShortMonth(copyFrom)" @click="open({ path: '/budget', query: { month, copy: copyFrom } })" />
      <button v-if="hasDated" type="button" class="calendar-view" :aria-pressed="agenda" :aria-label="$t('agendaView')" :title="agenda ? $t('showCalendar') : $t('showAllNamesInAList')"
        @click="agenda = !agenda">
        <component :is="agenda ? CalendarDays : List" :size="17" aria-hidden="true" />
        <span>{{ agenda ? $t('grid') : $t('agenda') }}</span>
      </button>
    </template>
    <p v-if="error" role="alert">{{ error }} <Button :label="$t('retry')" text @click="reload" /></p>
    <p v-else-if="!data" role="status">{{ $t('loadingCalendar') }}</p>
    <template v-else>
      <p v-if="!hasDated" class="calendar-note mb-2" role="status">{{ $t('noPaymentsHaveADateThisMonth') }}</p>
      <div class="calendar-frame" :class="{ 'agenda-frame': agenda }">
        <CalendarMap v-model="selected" :class="{ 'beside-agenda': agenda }" :days="days" :leading="leadingDays" :weekdays="weekdayNames"
          :today="today" :unscheduled="undated.length" @add="add" />
        <section class="month-calendar" :class="{ 'as-agenda': agenda }" aria-labelledby="calendar-title">
          <h2 id="calendar-title" class="sr-only">{{ $t('expectedPaymentsFor') }} {{ monthName(month) }}</h2>
          <div class="weekday-labels" aria-hidden="true">
            <span v-for="name in weekdayNames" :key="name">{{ name.slice(0, 3) }}</span>
          </div>
          <div ref="grid" class="calendar-days">
            <div v-for="n in leadingDays" :key="'before-' + n" class="outside-month" aria-hidden="true" />
            <div v-for="day in days" :key="day.iso" class="calendar-day" :class="{ 'empty-day': !day.rows.length, 'other-date': selected && selected !== day.iso, 'is-today': today === day.iso }"
              :data-date="day.iso">
              <div class="day-header">
                <h3 class="day-heading" :aria-label="day.title">
                  <button class="calendar-add" type="button" :aria-label="$t('addPaymentOn') + ' ' + day.title" :title="$t('addPaymentOn') + ' ' + day.title"
                    :data-budget-opener="'add-' + day.iso" @click="add(day.number, $event)">
                    <time :datetime="day.iso"><span class="desktop-number">{{ day.number }}</span><span class="agenda-date">{{ day.title }}</span></time>
                    <span v-if="day.iso === today" class="day-now">{{ $t('todayLabel') }}</span>
                    <Plus :size="14" aria-hidden="true" />
                  </button>
                </h3>
                <button v-if="day.rows.length > visible(day.number)" type="button" class="expand-day" :aria-expanded="expanded.has(day.iso)" @click="toggle(day.iso)">
                  {{ expanded.has(day.iso) ? $t('showFewer') : `+${day.rows.length - visible(day.number)} ${$t('more')}` }}<span class="sr-only"> {{ $t('paymentsOn') }} {{ day.title }}</span>
                </button>
              </div>
              <div class="day-payments">
                <CalendarPayment v-for="(row, index) in day.rows" :key="row.id" :row="row" :expanded="agenda || expanded.has(day.iso)"
                  :class="{ 'extra-payment': index >= visible(day.number) && !expanded.has(day.iso) }"
                  @edit="openEditor({ kind: 'occurrence', row, receive: row.link?.kind === 'income' }, $event)" />
              </div>
            </div>
            <div v-for="n in trailingDays" :key="'after-' + n" class="outside-month" aria-hidden="true" />
          </div>
        </section>
        <section v-if="undated.length" class="unscheduled wt-card" :class="{ 'other-date': selected && selected !== 'undated', 'show-all': agenda, 'only-unscheduled': selected === 'undated' }" :aria-label="$t('unscheduledPayments')">
          <h2 class="text-sm">{{ $t('unscheduledPayments') }}</h2>
          <div class="grid sm:grid-cols-2 md:grid-cols-3 gap-x-2">
            <CalendarPayment v-for="(row, index) in undated" :key="row.id" :row="row" :expanded="agenda || expanded.has('undated')"
              :class="{ 'extra-payment': index >= 3 && !expanded.has('undated') }" @edit="openEditor({ kind: 'occurrence', row, receive: row.link?.kind === 'income' }, $event)" />
          </div>
          <button v-if="undated.length > 3 && !agenda" type="button" class="expand-day" :aria-expanded="expanded.has('undated')" @click="toggle('undated')">
            {{ expanded.has('undated') ? $t('showFewer') : `+${undated.length - 3} ${$t('more')}` }}<span class="sr-only"> {{ $t('unscheduledPaymentsLabel') }}</span>
          </button>
        </section>
      </div>
    </template>
    <BudgetEditor v-if="target && state" :state="state" :target="target" @close="target = undefined" @reload="reload" />
  </BudgetLayout>
</template>

<style scoped>
.calendar-frame { display: contents; }
.calendar-view { display: flex; gap: .45rem; align-items: center; justify-content: center; min-width: 2.5rem; min-height: 2.5rem; font-size: .85rem; font-weight: 600; border: 1px solid var(--wt-surface-border); background: var(--wt-surface); border-radius: var(--wt-radius); }
.calendar-view:hover, .calendar-view[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-selected); }
@container (min-width: 63rem) {
  .calendar-view { min-width: 6rem; }
}
@container (max-width: 62.999rem) {
  .calendar-view span { display: none; }
}
.month-calendar { border-radius: var(--wt-radius); border: 1px solid var(--wt-surface-border); overflow: clip; background: var(--wt-surface-border); }
.weekday-labels, .calendar-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; }
.weekday-labels { font-size: .75rem; font-weight: 600; margin-bottom: 1px; }
.weekday-labels span { background: var(--wt-surface); padding: .25rem .5rem; color: var(--wt-text-muted); }
.calendar-day { display: flex; flex-direction: column; min-width: 0; background: var(--wt-surface); }
.day-header { display: flex; justify-content: space-between; align-items: center; }
.day-heading { margin: 0; padding-inline: .25rem; font-size: .8125rem; font-weight: 600; }
.expand-day { border-radius: var(--wt-radius); min-height: 1.5rem; padding-inline: .25rem; color: var(--wt-accent); font-size: .75rem; font-weight: 600; }
.expand-day:hover { background: var(--wt-hover); }
.expand-day:focus-visible { outline-offset: -2px; }
.outside-month { background: var(--wt-bg); }
.calendar-note { color: var(--wt-text-muted); font-size: .8125rem; }
.unscheduled { display: grid; gap: .75rem; margin-top: var(--budget-gap); padding: .75rem; }
.agenda-date { display: none; }
.day-payments { display: contents; }
@media (min-width: 768px) {
  .calendar-day { min-height: clamp(4rem, 9.5svh, 5.5rem); padding: 0 .25rem .125rem; --payment-height: 1.375rem; }
  .day-header, .day-header .expand-day { min-height: 1.25rem; }
  .month-calendar:not(.as-agenda) .extra-payment, .unscheduled:not(.show-all) .extra-payment { display: none; }
  .month-calendar.as-agenda { border: 0; border-radius: 0; background: transparent; box-shadow: none; overflow: visible; }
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
  .as-agenda .calendar-add { min-height: 2rem; padding-inline: .5rem; }
  .as-agenda .calendar-day :deep(.calendar-payment) { min-height: 2.25rem; padding-block: .35rem; }
  .unscheduled { grid-template-columns: auto 1fr auto; align-items: center; padding: .25rem .5rem; }
}
@media (min-width: 768px) and (max-height: 660px) {
  html[data-design=willow] .month-calendar .weekday-labels span { padding-block: .2rem; }
  html[data-design=willow] .unscheduled.wt-card { padding-block: .3rem; }
  .weekday-labels span, .unscheduled { padding-block: .125rem; }
  .calendar-day { --payment-height: 1.25rem; }
}
@media (max-width: 767px) {
  .calendar-view, .calendar-day.other-date, .unscheduled.other-date { display: none; }
  .month-calendar { border: 0; border-radius: 0; background: transparent; overflow: visible; }
  .weekday-labels, .desktop-number, .empty-day, .outside-month, .expand-day { display: none; }
  .agenda-date { display: inline; }
  .calendar-days { display: flex; flex-direction: column; gap: .65rem; }
  .calendar-day:not(.empty-day) { border: 1px solid var(--wt-surface-border); border-radius: .5rem; min-height: 0; padding: .6rem; }
  .day-heading { padding: .1rem .15rem .3rem; font-size: .95rem; }
}
</style>
