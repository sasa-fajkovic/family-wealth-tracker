<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Copy } from '@lucide/vue'
import Button from 'primevue/button'
import { useActionDialog } from '../../composables/useActionDialog'
import { copyMonth, startedMonths } from '../../composables/useBudgetMonth'
import Season from '../../design/family/Season.vue'
import { tr } from '../../i18n'
import type { BudgetMonth } from '../../types/budget'
import { monthName } from '../../utils/budget'
import { focusMonth } from '../../utils/budgetInput'
import { hasKeyboard } from '../../utils/keyboard'

const props = defineProps<{ data: BudgetMonth; expected?: boolean }>()
const { show } = useActionDialog()
const copying = ref(false)
const error = ref('')
const others = computed(() => props.data.filled_months.some(month => month !== props.data.month && month !== props.data.copy_from))

function focusFirstAmount() {
  const amount = hasKeyboard() && document.querySelector<HTMLElement>('.amount-cell input')
  if (amount) amount.focus()
  else focusMonth()
}
async function copy(from: string) {
  copying.value = true
  error.value = ''
  try {
    await copyMonth(props.data.month, from)
    void nextTick(focusFirstAmount)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  } finally {
    copying.value = false
  }
}
function start() {
  startedMonths.add(props.data.month)
  void nextTick(() => document.querySelector<HTMLElement>('.plan-add')?.focus({ preventScroll: true }))
}
function choose(event: Event) {
  show({ kind: 'budget', month: props.data.month, form: 'copy' }, event.currentTarget as HTMLElement)
}
</script>

<template>
  <section v-if="expected" class="wt-card copy-note">
    <p>{{ data.copy_from && data.copy_from < data.month ? $t('monthNotFilled', { month: monthName(data.month), from: monthName(data.copy_from) }) : $t('monthNotFilledRepeats', { month: monthName(data.month) }) }}</p>
    <Button v-if="data.copy_from" severity="secondary" outlined :loading="copying" @click="copy(data.copy_from)">
      <Copy aria-hidden="true" />{{ $t('copyMonth', { month: monthName(data.copy_from) }) }}
    </Button>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
  <section v-else class="wt-card empty-month" aria-labelledby="empty-month-title">
    <Season :month="data.month" />
    <h2 id="empty-month-title">{{ $t('noPlanYet', { month: monthName(data.month) }) }}</h2>
    <p>{{ data.copy_from ? $t('emptyMonthDetails') : $t('firstMonthDetails') }}</p>
    <div>
      <Button v-if="data.copy_from" :loading="copying" @click="copy(data.copy_from)">
        <Copy aria-hidden="true" />{{ $t('copyMonth', { month: monthName(data.copy_from) }) }}
      </Button>
      <Button v-if="others" severity="secondary" outlined :disabled="copying" :label="$t('chooseAnotherMonth')" @click="choose" />
      <Button :text="!!data.copy_from" :disabled="copying" :label="$t('startEmpty')" @click="start" />
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
