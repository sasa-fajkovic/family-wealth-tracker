<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarCheck } from '@lucide/vue'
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
const months = computed(() => Array.from({ length: 7 }, (_, index) => {
  const value = shiftMonth(props.month, index - 3)
  return { value, name: monthLabel(Number(value.slice(5))), year: value.slice(0, 4), ...stateOf(value) }
}))
</script>

<template>
  <PageShell class="budget-page">
    <header class="budget-toolbar">
      <h1 class="wt-page-title">{{ $t('budget') }}</h1>
      <SectionTabs />
      <MonthPicker ref="picker" :month="month" :label="$t('budgetMonth')" @select="$emit('select', $event)" />
    </header>
    <div class="budget-months">
      <nav class="months" :aria-label="$t('budgetMonths')">
        <button v-for="period in months" :key="period.value" type="button" :aria-current="period.value === month ? 'date' : undefined"
          :aria-label="period.label" :title="period.label" :class="period.state"
          v-bind="period.value === month && { 'aria-haspopup': 'dialog', 'aria-expanded': !!picker?.open }" :disabled="!isSupportedMonth(period.value)"
          @click="period.value === month ? picker?.toggle($event) : $emit('select', period.value)">
          {{ period.name }} <span>{{ period.year }}</span>
        </button>
      </nav>
      <div class="budget-tools" :inert="switching">
        <button type="button" class="wt-period-current to-this-month" :disabled="month === currentMonth()" @click="$emit('select', currentMonth())">
          <CalendarCheck aria-hidden="true" /><span>{{ $t('thisMonth') }}</span>
        </button>
        <slot name="tools" />
      </div>
    </div>
    <div class="month-body" :inert="switching" :aria-busy="switching">
      <slot />
    </div>
    <p v-if="switching" class="month-wait" role="status">{{ $t('loading') }} {{ formatMonth(month) }}…</p>
  </PageShell>
</template>
