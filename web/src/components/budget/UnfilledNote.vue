<script setup lang="ts">
import type { BudgetMonth } from '../../types/budget'
import { currentMonth, monthName } from '../../utils/budget'

defineProps<{ data: BudgetMonth }>()
</script>

<template>
  <p v-if="!data.filled && data.copy_from && data.month >= currentMonth()" class="form-hint">{{ $t('copyMonthFirst', { month: monthName(data.month) }) }}</p>
</template>
