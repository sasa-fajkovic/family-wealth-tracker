<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import Popover from 'primevue/popover'
import { CalendarCheck } from '@lucide/vue'
import { currentMonth, isSupportedMonth, maxMonth, minMonth, shiftMonth } from '../../utils/budget'
import { formatMonth, monthLabel } from '../../utils/format'

const props = withDefaults(defineProps<{ month: string; label?: string; unselected?: boolean; stateOf?: (month: string) => { state?: string; label: string } }>(), {
  label: tr('month'),
  stateOf: undefined,
})
const emit = defineEmits<{ select: [month: string] }>()

const popover = ref<InstanceType<typeof Popover>>()
const panel = ref<HTMLElement>()
const open = ref(false)
const year = ref(Number(props.month.slice(0, 4)))
watch(() => props.month, value => { year.value = Number(value.slice(0, 4)) })

const today = computed(() => currentMonth())
const previous = computed(() => shiftMonth(props.month, -1))
const next = computed(() => shiftMonth(props.month, 1))
const months = computed(() => Array.from({ length: 12 }, (_, index) => {
  const value = `${String(year.value).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}`
  return { value, short: monthLabel(index + 1), label: formatMonth(value), ...props.stateOf?.(value) }
}))

function select(value: string) {
  if (!isSupportedMonth(value) || (!props.unselected && value === props.month)) return
  emit('select', value)
}

function toggle(event: Event) {
  year.value = Number(props.month.slice(0, 4))
  popover.value?.toggle(event)
}

async function shown() {
  open.value = true
  await nextTick()
  panel.value?.querySelector<HTMLElement>('[aria-current="true"]')?.focus()
}

function choose(value: string) {
  popover.value?.hide()
  select(value)
}
</script>

<template>
  <div class="wt-month-picker">
    <button v-if="!$slots.trigger" type="button" class="wt-period-current" :disabled="month === today || !isSupportedMonth(today)" @click="select(today)">
      <CalendarCheck aria-hidden="true" /><span>{{ $t('thisMonth') }}</span>
    </button>
    <slot v-if="$slots.trigger" name="trigger" :open="open" :toggle="toggle" />
    <div v-else class="wt-period-group">
      <button type="button" class="wt-period-arrow" :aria-label="$t('previousMonth')" :disabled="!isSupportedMonth(previous)" @click="select(previous)">
        <i class="pi pi-chevron-left" aria-hidden="true" />
      </button>
      <button type="button" class="wt-month-trigger" data-month-trigger :aria-label="`${label}: ${formatMonth(month)}`"
        aria-haspopup="dialog" :aria-expanded="open" @click="toggle">
        <span class="wt-month-full">{{ formatMonth(month) }}</span>
        <span class="wt-month-short" hidden>{{ formatMonth(month, 'short') }}</span>
        <i class="pi pi-chevron-down" aria-hidden="true" />
      </button>
      <button type="button" class="wt-period-arrow" :aria-label="$t('nextMonth')" :disabled="!isSupportedMonth(next)" @click="select(next)">
        <i class="pi pi-chevron-right" aria-hidden="true" />
      </button>
    </div>
    <Popover ref="popover" class="wt-month-popover" @show="shown" @hide="open = false">
      <div ref="panel" class="wt-month-panel" role="dialog" :aria-label="tr('choosePeriodLabel', { label: label.toLowerCase() })">
        <div class="wt-month-panel-year">
          <button type="button" class="wt-period-arrow" :aria-label="$t('previousYear')" :disabled="year <= Number(minMonth.slice(0, 4))" @click="year--">
            <i class="pi pi-chevron-left" aria-hidden="true" />
          </button>
          <strong aria-live="polite">{{ year }}</strong>
          <button type="button" class="wt-period-arrow" :aria-label="$t('nextYear')" :disabled="year >= Number(maxMonth.slice(0, 4))" @click="year++">
            <i class="pi pi-chevron-right" aria-hidden="true" />
          </button>
        </div>
        <div class="wt-month-panel-grid">
          <button v-for="item in months" :key="item.value" type="button" :aria-label="item.label" :title="stateOf && item.label"
            :aria-current="!unselected && item.value === month ? 'true' : undefined" :class="[item.state, { 'is-today': item.value === today }]"
            :disabled="!isSupportedMonth(item.value)" @click="choose(item.value)">
            {{ item.short }}
          </button>
        </div>
      </div>
    </Popover>
  </div>
</template>
