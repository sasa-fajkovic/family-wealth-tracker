<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarCheck } from '@lucide/vue'
import { onPhone } from '../../design/size'
import { tr } from '../../i18n'
import type { BudgetMonth } from '../../types/budget'
import { budgetMoney, currentMonth, isSupportedMonth, shiftMonth } from '../../utils/budget'
import { formatMonth, monthLabel } from '../../utils/format'
import MonthPicker from '../ui/MonthPicker.vue'
import PageShell from '../ui/PageShell.vue'
import SectionTabs from '../ui/SectionTabs.vue'

const props = defineProps<{ month: string; switching: boolean; data?: BudgetMonth }>()
defineEmits<{ select: [month: string] }>()
const picker = ref<InstanceType<typeof MonthPicker>>()
function stateOf(month: string) {
  const name = formatMonth(month)
  if (!props.data) return { state: '', label: name }
  const left = props.data.unbalanced_months.find(row => row.month === month)?.left_cents ?? 0
  if (left) return { state: left > 0 ? 'rest' : 'over', label: tr(left > 0 ? 'amountLeftIn' : 'amountTooMuchIn', { month: name, amount: budgetMoney(Math.abs(left)) }) }
  return props.data.filled_months.includes(month) ? { state: 'filled', label: tr('zeroLeftIn', { month: name }) } : { state: 'empty', label: tr('monthNoPlan', { month: name }) }
}
const months = computed(() => (onPhone.value ? [-1, 0, 1] : [-3, -2, -1, 0, 1, 2, 3]).map(step => {
  const value = shiftMonth(props.month, step)
  return { value, name: monthLabel(Number(value.slice(5))), year: value.slice(0, 4), today: value === currentMonth(), ...stateOf(value) }
}))
const away = computed(() => !months.value.some(({ today }) => today))
</script>

<template>
  <PageShell class="budget-page">
    <header class="budget-toolbar">
      <h1 class="wt-page-title">{{ $t('budget') }}</h1>
      <SectionTabs />
      <div v-if="$slots.tools" class="budget-tools" :inert="switching"><slot name="tools" /></div>
      <MonthPicker ref="picker" :month="month" :label="$t('budgetMonth')" @select="$emit('select', $event)" />
      <nav class="months" :aria-label="$t('budgetMonths')">
        <button v-for="period in months" :key="period.value" type="button" :aria-current="period.value === month ? 'date' : undefined"
          :aria-label="period.label" :title="period.label" :class="[period.state, { today: period.today }]"
          v-bind="period.value === month && { 'aria-haspopup': 'dialog', 'aria-expanded': !!picker?.open }" :disabled="!isSupportedMonth(period.value)"
          @click="period.value === month ? picker?.toggle($event) : $emit('select', period.value)">
          {{ period.name }} <span>{{ period.year }}</span>
        </button>
        <button v-if="away && onPhone" type="button" class="to-this-month" :aria-label="$t('thisMonth')" :title="$t('thisMonth')"
          @click="$emit('select', currentMonth())"><CalendarCheck aria-hidden="true" /></button>
      </nav>
    </header>
    <div class="month-body" :inert="switching" :aria-busy="switching">
      <slot />
    </div>
    <p v-if="switching" class="month-wait" role="status">{{ $t('loading') }} {{ formatMonth(month) }}…</p>
  </PageShell>
</template>
