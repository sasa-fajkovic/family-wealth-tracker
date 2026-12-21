<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { isMonth, monthName, shiftMonth } from '../../utils/budget'

const props = defineProps<{ start: string; optional?: boolean; removable?: boolean }>()
const field = ref<HTMLInputElement>()
onMounted(() => {
  if (props.optional) field.value?.focus()
})
const month = defineModel<string>({ required: true })
</script>

<template>
  <div class="rule-end wt-fields">
    <label>{{ $t('stopFrom') }}{{ optional ? ' (optional)' : '' }}
      <input ref="field" v-model="month" type="month" :min="optional && isMonth(start) ? shiftMonth(start, 1) : start" max="9999-12" :required="!optional && !removable">
    </label>
    <button v-if="removable && month" type="button" class="remove-end" @click="month = ''">{{ $t('removeEndDate') }}</button>
    <p role="status" v-if="month && isMonth(month) && month >= start">
      {{ $t('noPaymentsFrom') }} <strong>{{ monthName(month) }}</strong> {{ $t('onward') }}
      <template v-if="month > start">{{ $t('keepTheScheduleThrough') }} {{ monthName(shiftMonth(month, -1)) }}.</template>
      <template v-else>{{ $t('thisStopsTheRuleInItsFirstMonth') }}</template>
    </p>
    <p v-else-if="!month && removable" role="status">{{ $t('repeatWithoutAnEndDatePreviouslySkippedMonths') }}</p>
    <p v-else-if="!month && optional">{{ $t('leaveBlankToRepeatIndefinitely') }}</p>
    <p v-else>{{ $t('chooseTheFirstMonthWithoutThisPayment') }}</p>
  </div>
</template>

<style scoped>
.remove-end { justify-self: start; color: var(--wt-accent); font: inherit; font-size: .87rem; font-weight: 500; border: 0; background: none; padding: .35rem 0; cursor: pointer; }
.remove-end:hover { text-decoration: underline; }
.rule-end { display: grid; gap: .45rem; }
p { margin: 0; color: var(--wt-text-muted); font-size: .82rem; line-height: 1.5; }
strong { color: var(--wt-text); }
</style>
