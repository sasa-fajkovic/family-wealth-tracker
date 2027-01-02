<script setup lang="ts">
import { computed } from 'vue'
import { monthName } from '../../utils/budget'
import { dueMonths, endLabel, everyLabel, intervals, type Interval, type Schedule } from '../../utils/repeats'
import ChoiceField from '../ui/ChoiceField.vue'
import HelpField from '../ui/HelpField.vue'

const props = defineProps<{ month: string; listed: boolean; ends?: boolean; before?: Schedule }>()
const schedule = defineModel<Schedule>({ required: true })
const choices = computed(() => intervals.filter(every => every > 1 || props.listed || !props.before).map(value => ({ value, label: !value && props.ends ? endLabel(props.month) : everyLabel(value) })))
const months = computed(() => dueMonths(props.month, schedule.value.every, props.before).map(value => ({ value, label: monthName(value) })))
const every = computed({
  get: () => schedule.value.every,
  set: (every: Interval) => {
    const { before, month } = props
    const { next } = schedule.value
    schedule.value = { every, next: before?.every === every ? before.next : dueMonths(month, every).includes(next) ? next : month }
  },
})
const next = computed({ get: () => schedule.value.next, set: next => { schedule.value = { ...schedule.value, next } } })
</script>

<template>
  <div class="form-pair">
    <HelpField :text="$t('helpRepeats')" :about="$t('repeats')">
      <ChoiceField v-model="every" :label="$t('repeats')" :options="choices" />
    </HelpField>
    <HelpField v-if="months.length" :text="$t('helpNextDue')" :about="$t('nextDue')">
      <ChoiceField v-model="next" :label="$t('nextDue')" :options="months" />
    </HelpField>
  </div>
  <p v-if="listed && months.length && next !== month" class="form-hint" role="status">{{ $t('removesFromMonth', { month: monthName(month) }) }}</p>
</template>

<style scoped>
@media (max-width: 767px) {
  .form-pair :deep(.p-select-label) { font-size: .9rem; }
}
</style>
