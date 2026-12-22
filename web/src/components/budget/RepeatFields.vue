<script setup lang="ts">
import { computed } from 'vue'
import { monthName } from '../../utils/budget'
import { dueMonths, everyLabel, intervals, type Interval, type Schedule } from '../../utils/repeats'
import ChoiceField from '../ui/ChoiceField.vue'

const props = defineProps<{ month: string; listed: boolean; before?: Schedule; always?: boolean }>()
const schedule = defineModel<Schedule>({ required: true })
const choices = computed(() => intervals.filter(every => !props.always || every > 1).map(value => ({ value, label: everyLabel(value) })))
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
  <div :class="{ 'form-pair even': months.length }">
    <ChoiceField v-model="every" :label="$t('repeats')" :options="choices" />
    <ChoiceField v-if="months.length" v-model="next" :label="$t('nextDue')" :options="months" />
  </div>
  <p v-if="listed && months.length && next !== month" class="form-hint" role="status">{{ $t('removesFromMonth', { month: monthName(month) }) }}</p>
</template>

<style scoped>
@media (max-width: 767px) {
  .even :deep(.p-select-label) { font-size: .9rem; }
}
</style>
