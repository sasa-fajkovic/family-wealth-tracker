<script setup lang="ts">
import { tr } from '../../i18n'
import { computed } from 'vue'
import { List } from '@lucide/vue'
import type { BudgetOccurrence } from '../../types/budget'
import { planColor } from '../../design/planColors'

const props = defineProps<{
  days: { iso: string; number: number; title: string; rows: BudgetOccurrence[] }[]
  leading: number
  weekdays: string[]
  today: string
  unscheduled: number
}>()
const selected = defineModel<string>({ required: true })
defineEmits<{ add: [day: number, event: Event] }>()
const items = computed(() => props.days.map(day => ({
  ...day,
  colors: Array.from(new Set(day.rows.map(row => row.bucket === 'income' ? 'var(--chart-in)' : planColor(row.category)))).slice(0, 3),
  label: day.rows.length ? tr(day.rows.length === 1 ? 'showPaymentOn' : 'showPaymentsOn', { count: day.rows.length, day: day.title }) : tr('addPaymentOn') + ' ' + day.title,
})))
function select(key: string) {
  selected.value = selected.value === key ? '' : key
}
</script>

<template>
  <div class="calendar-map wt-card" role="group" :aria-label="$t('chooseADay')">
    <div class="date-grid">
      <span v-for="name in weekdays" :key="name" aria-hidden="true">{{ name.slice(0, 3) }}</span>
      <button v-for="day in items" :key="day.iso" type="button" class="map-day"
        :style="day.number === 1 ? { gridColumnStart: leading + 1 } : undefined"
        :aria-current="today === day.iso ? 'date' : undefined"
        :aria-pressed="day.rows.length ? selected === day.iso : undefined" :aria-label="day.label"
        :data-budget-opener="day.rows.length ? undefined : 'map-' + day.iso"
        @click="day.rows.length ? select(day.iso) : $emit('add', day.number, $event)">
        {{ day.number }}
        <span class="date-dots" aria-hidden="true">
          <i v-for="color in day.colors" :key="color" :style="{ backgroundColor: color }" />
        </span>
      </button>
    </div>
    <div v-if="unscheduled || selected" class="agenda-links">
      <button type="button" :aria-pressed="!selected" @click="selected = ''"><List :size="16" aria-hidden="true" />{{ $t('allDates') }}</button>
      <button v-if="unscheduled" type="button" :aria-pressed="selected === 'undated'" @click="select('undated')">
        {{ $t('unscheduled') }}{{ unscheduled }})
      </button>
    </div>
  </div>
</template>

<style scoped>
@media (min-width: 768px) {
  .calendar-map:not(.beside-agenda) { display: none; }
}
.calendar-map { display: block; padding: .5rem; margin-bottom: .75rem; }
.date-grid { display: grid; grid-template-columns: repeat(7, minmax(0,1fr)); }
.date-grid > span { text-align: center; color: var(--wt-text-muted); font-weight: 600; font-size: .75rem; padding: .25rem 0; }
.map-day { display: grid; justify-items: center; align-content: center; gap: .18rem; min-height: clamp(2.4rem,5.2svh,2.85rem); font-size: .875rem; padding-top: .25rem; border-radius: .65rem; }
.map-day[aria-pressed] { font-weight: 650; color: var(--wt-text); }
.map-day[aria-current] { box-shadow: inset 0 0 0 1.5px var(--wt-accent); }
.date-dots { height: .3rem; display: flex; gap: .12rem; }
.date-dots i { width: .3rem; border-radius: 50%; }
.agenda-links { display: flex; justify-content: space-between; gap: .25rem; border-top: 1px solid var(--wt-surface-border); padding-top: .4rem; margin-top: .35rem; }
.agenda-links button { display: inline-flex; gap: .4rem; align-items: center; padding-inline: .65rem; font-size: .8rem; font-weight: 600; min-height: 2.4rem; border-radius: .6rem; }
.calendar-map button:hover { color: var(--wt-accent); background: var(--wt-selected); }
.calendar-map button[aria-pressed=true] { color: var(--wt-on-action); background: var(--wt-action); }
.map-day[aria-pressed=true] .date-dots i { outline: 1px solid var(--wt-on-action); }
</style>
