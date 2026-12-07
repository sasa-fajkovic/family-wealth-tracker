<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import Button from 'primevue/button'
import BudgetEditor from '../components/budget/BudgetEditor.vue'
import BudgetMonthNav from '../components/budget/BudgetMonthNav.vue'
import CalendarPayment from '../components/budget/CalendarPayment.vue'
import PageShell from '../components/ui/PageShell.vue'
import { useBudgetMonth } from '../composables/useBudgetMonth'
import type { BudgetOccurrence } from '../types/budget'
import { monthName } from '../utils/budget'

const { month, selectMonth, data, state, target, openEditor, error, reload } = useBudgetMonth()
const expanded = reactive(new Set<string>())
watch(month, () => expanded.clear())
const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const fullDate = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const agendaDate = new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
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
    const date = new Date(iso + 'T00:00:00Z')
    return {
      number, iso, title: fullDate.format(date), agenda: agendaDate.format(date),
      rows: byDate.get(iso) ?? [],
    }
  })
})
const leadingDays = computed(() => (new Date(month.value + '-01T00:00:00Z').getUTCDay() + 6) % 7)
const trailingDays = computed(() => (7 - (leadingDays.value + days.value.length) % 7) % 7)
const undated = computed(() => data.value?.occurrences.filter(row => row.date === null) ?? [])
const hasDated = computed(() => days.value.some(day => day.rows.length))
</script>

<template>
  <PageShell>
    <main class="max-w-[92rem] mx-auto">
      <header class="flex flex-wrap justify-between items-end gap-3 mb-5">
        <h1 class="m-0 text-2xl font-bold tracking-tight">Payment calendar</h1>
        <BudgetMonthNav :month="month" @select="selectMonth" />
      </header>
      <p v-if="error" role="alert">{{ error }} <Button label="Retry" text @click="reload" /></p>
      <p v-else-if="!data" role="status">Loading calendar…</p>
      <template v-else>
        <div class="flex flex-wrap justify-between items-center gap-3 mb-3">
          <h2 class="m-0 text-xl">{{ monthName(month) }}</h2>
          <Button icon="pi pi-plus" label="One-off item" severity="secondary" data-budget-opener="new-one-off" @click="openEditor({ kind: 'new-one-off', month }, $event)" />
        </div>
        <p v-if="!hasDated" class="wt-card px-4 py-3 text-sm" role="status">No payments have a date this month.</p>
        <section class="month-calendar" :aria-label="`Expected payments for ${monthName(month)}`">
          <div class="weekday-labels" aria-hidden="true">
            <span v-for="name in weekdayNames" :key="name">{{ name.slice(0, 3) }}</span>
          </div>
          <div class="calendar-days">
            <div v-for="n in leadingDays" :key="'before-' + n" class="outside-month" aria-hidden="true" />
            <div v-for="day in days" :key="day.iso" class="calendar-day" :class="{ 'empty-day': !day.rows.length }"
              :data-date="day.iso">
              <h3 class="day-heading" :aria-label="day.title">
                <time :datetime="day.iso" :aria-label="day.title"><span class="desktop-number">{{ day.number }}</span><span class="agenda-date">{{ day.agenda }}</span></time>
              </h3>
              <CalendarPayment v-for="(row, index) in day.rows" :key="row.id" :row="row" :class="{ 'extra-payment': index >= 3 && !expanded.has(day.iso) }"
                @edit="openEditor({ kind: 'occurrence', row }, $event)" />
              <button v-if="day.rows.length > 3" type="button" class="expand-day" :aria-expanded="expanded.has(day.iso)"
                :aria-label="`${expanded.has(day.iso) ? 'Show fewer' : 'Show all'} payments for ${day.title}`"
                @click="expanded.has(day.iso) ? expanded.delete(day.iso) : expanded.add(day.iso)">
                {{ expanded.has(day.iso) ? 'Show fewer' : `+${day.rows.length - 3} more` }}
              </button>
            </div>
            <div v-for="n in trailingDays" :key="'after-' + n" class="outside-month" aria-hidden="true" />
          </div>
        </section>
        <section v-if="undated.length" class="wt-card p-4 mt-4" aria-label="Unscheduled payments">
          <h2 class="m-0 text-lg">Unscheduled payments</h2>
          <p class="mt-1 mb-3 text-sm text-gray-600 dark:text-zinc-300">Included in this month’s plan. Choose an item to add a date.</p>
          <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            <CalendarPayment v-for="row in undated" :key="row.id" :row="row" @edit="openEditor({ kind: 'occurrence', row }, $event)" />
          </div>
        </section>
      </template>
      <BudgetEditor v-if="target && state" :state="state" :target="target" @close="target = undefined" @reload="reload" />
    </main>
  </PageShell>
</template>

<style scoped>
.month-calendar { border-radius: var(--wt-radius); border: 1px solid var(--wt-surface-border); overflow: clip; background: var(--wt-surface-border); }
.weekday-labels, .calendar-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; }
.weekday-labels { font-size: .75rem; font-weight: 650; margin-bottom: 1px; }
.weekday-labels span { background: var(--wt-surface); padding: .5rem .65rem; }
.calendar-day { display: flex; flex-direction: column; min-width: 0; min-height: 5.5rem; gap: .3rem; padding: .35rem; background: var(--wt-surface); }
.day-heading { margin: 0; padding: .2rem .25rem; font-size: .8rem; }
.expand-day { border: 0; border-radius: .35rem; min-height: 44px; padding: .25rem .4rem; color: var(--wt-text); background: transparent; font: inherit; font-size: .8rem; text-align: left; cursor: pointer; }
.expand-day:hover { background: var(--wt-bg); }
.extra-payment { display: none; }
.outside-month { background: var(--wt-bg); }
.agenda-date { display: none; }
@media (max-width: 767px) {
  .month-calendar { border: 0; border-radius: 0; background: transparent; overflow: visible; }
  .weekday-labels, .desktop-number, .empty-day, .outside-month, .expand-day { display: none; }
  .extra-payment { display: grid; }
  .agenda-date { display: inline; }
  .calendar-days { display: flex; flex-direction: column; gap: .65rem; }
  .calendar-day:not(.empty-day) { border: 1px solid var(--wt-surface-border); border-radius: .5rem; min-height: 0; padding: .6rem; }
  .day-heading { padding: .1rem .15rem .3rem; font-size: .95rem; }
}
</style>
