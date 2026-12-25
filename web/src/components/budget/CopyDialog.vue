<script setup lang="ts">
import { ref } from 'vue'
import type { BudgetAction } from '../../composables/useActionDialog'
import { copyMonth } from '../../composables/useBudgetMonth'
import type { BudgetMonth } from '../../types/budget'
import { monthName } from '../../utils/budget'
import ChoiceField from '../ui/ChoiceField.vue'
import BudgetForm from './BudgetForm.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ action: BudgetAction; data: BudgetMonth }>()
defineEmits<{ close: [] }>()
const { month, filled, filled_months, copy_from } = props.data
const options = filled_months.filter(value => value !== month).reverse().map(value => ({ value, label: monthName(value) }))
const from = ref(props.action.id ?? copy_from ?? '')
</script>

<template>
  <BudgetForm :title="$t('copyInto', { month: monthName(month) })" :ready="!filled && !!from" :action="filled ? $t('replace') : $t('copy')" :save="() => copyMonth(month, from)" @close="$emit('close')">
    <ChoiceField v-model="from" :label="$t('copyFromMonth')" :options="options" :placeholder="options.length ? $t('chooseAMonth') : $t('noOtherMonths')" required />
    <p>{{ filled ? $t('replaceMonthDetails', { month: monthName(month) }) : $t('copyMonthDetails') }}</p>
  </BudgetForm>
</template>
