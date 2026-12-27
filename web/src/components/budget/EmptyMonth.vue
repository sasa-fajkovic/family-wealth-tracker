<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { Copy } from '@lucide/vue'
import Button from 'primevue/button'
import { useActionDialog } from '../../composables/useActionDialog'
import { expectedIn, startedMonths } from '../../composables/useBudgetMonth'
import Season from '../../design/family/Season.vue'
import type { BudgetMonth } from '../../types/budget'
import { monthName } from '../../utils/budget'

const props = defineProps<{ data: BudgetMonth; brief?: boolean }>()
const waiting = computed(() => !!expectedIn(props.data))
const copies = computed(() => !!props.data.copy_from && props.data.copy_from < props.data.month)
const { show } = useActionDialog()

function start() {
  startedMonths.add(props.data.month)
  void nextTick(() => document.querySelector<HTMLElement>('.plan-add')?.focus({ preventScroll: true }))
}
function copy(event: Event) {
  show({ kind: 'budget', month: props.data.month, form: 'copy' }, event.currentTarget as HTMLElement)
}
</script>

<template>
  <section v-if="brief && waiting" class="wt-card copy-note">
    <p>{{ copies ? $t('monthNotFilled', { month: monthName(data.month), from: monthName(data.copy_from!) }) : $t('monthNotFilledRepeats', { month: monthName(data.month) }) }}</p>
    <div>
      <Button v-if="data.copy_from" severity="secondary" outlined @click="copy">
        <Copy aria-hidden="true" />{{ $t('copyMonth', { month: monthName(data.copy_from) }) }}
      </Button>
      <Button text :label="$t('startEmpty')" @click="start" />
    </div>
  </section>
  <section v-else class="wt-card empty-month" aria-labelledby="empty-month-title">
    <Season :month="data.month" />
    <h2 id="empty-month-title">{{ $t('noPlanYet', { month: monthName(data.month) }) }}</h2>
    <p v-if="waiting">{{ copies ? $t('previewOfCopy', { from: monthName(data.copy_from!) }) : $t('previewOfRepeats') }}</p>
    <p v-else>{{ data.copy_from ? $t('emptyMonthDetails') : $t('firstMonthDetails') }}</p>
    <div>
      <Button v-if="data.copy_from" @click="copy">
        <Copy aria-hidden="true" />{{ $t('copyMonth', { month: monthName(data.copy_from) }) }}
      </Button>
      <Button :text="!!data.copy_from" :label="$t('startEmpty')" @click="start" />
    </div>
  </section>
</template>
