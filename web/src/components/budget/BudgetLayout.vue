<script setup lang="ts">
import { tr } from '../../i18n'
import type { BudgetMonth } from '../../types/budget'
import { budgetMoney } from '../../utils/budget'
import { formatMonth } from '../../utils/format'
import MonthPicker from '../ui/MonthPicker.vue'
import PageShell from '../ui/PageShell.vue'
import SectionTabs from '../ui/SectionTabs.vue'

const props = defineProps<{ month: string; switching: boolean; data?: BudgetMonth; inside?: boolean; bare?: boolean }>()
defineEmits<{ select: [month: string] }>()
function stateOf(month: string) {
  const name = formatMonth(month)
  if (!props.data) return { label: name }
  const left = props.data.unbalanced_months.find(row => row.month === month)?.left_cents ?? 0
  if (left) return { state: left > 0 ? 'rest' : 'over', label: tr(left > 0 ? 'amountLeftIn' : 'amountTooMuchIn', { month: name, amount: budgetMoney(Math.abs(left)) }) }
  return props.data.filled_months.includes(month) ? { state: 'filled', label: tr('zeroLeftIn', { month: name }) } : { label: tr('monthNoPlan', { month: name }) }
}
</script>

<template>
  <component :is="inside ? 'div' : PageShell" class="budget-page" :class="inside ? 'inside' : 'wide-page'">
    <header v-if="!bare" class="budget-toolbar">
      <template v-if="!inside">
        <h1 class="wt-page-title">{{ $t('budget') }}</h1>
        <SectionTabs />
      </template>
      <div v-if="$slots.tools" class="budget-tools" :inert="switching"><slot name="tools" /></div>
      <MonthPicker :month="month" :label="$t('budgetMonth')" :state-of="stateOf" @select="$emit('select', $event)" />
    </header>
    <div class="month-body" :inert="switching" :aria-busy="switching">
      <slot />
    </div>
    <p v-if="switching" class="month-wait" role="status">{{ $t('loading') }} {{ formatMonth(month) }}…</p>
  </component>
</template>
