<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, recordIncome } from '../../api/client'
import { refreshBudget } from '../../composables/useBudgetMonth'
import { useDataRefresh } from '../../composables/useDataRefresh'
import type { BudgetOccurrence, HouseholdLink } from '../../types/budget'
import { amountInput, budgetMoney, receivedCents, monthName } from '../../utils/budget'

const props = defineProps<{ row: BudgetOccurrence; link: Extract<HouseholdLink, { kind: 'income' }>; revision: string }>()
const emit = defineEmits<{ close: []; edit: []; reload: [] }>()
const { notifyDataPointsChanged } = useDataRefresh()
const { link, row } = props
const received = link.received_cents !== null
const text = ref(amountInput(row.amount_cents))
const saving = ref(false)
const conflict = ref(false)
const error = ref('')
const difference = computed(() => {
  try { return receivedCents(text.value) - link.expected_cents } catch { return null }
})

async function save() {
  if (saving.value || conflict.value) return
  saving.value = true
  error.value = ''
  try {
    await recordIncome({
      rule_id: row.source_id, month: row.month, revision: props.revision,
      amount_cents: receivedCents(text.value), previous: link.receipt,
    })
    notifyDataPointsChanged()
    refreshBudget()
    emit('close')
  } catch (e) {
    conflict.value = e instanceof ApiError && e.status === 409
    error.value = e instanceof Error ? e.message : tr('couldNotSaveYourIncome')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog visible modal :header="received ? $t('editReceivedIncome') : $t('confirmIncome')" :draggable="false" :closable="!saving"
    :close-on-escape="!saving" :dismissable-mask="!saving" :style="{ width: '26rem', maxWidth: '95vw' }"
    @update:visible="visible => { if (!visible && !saving) emit('close') }">
    <form id="receipt-form" @submit.prevent="save">
      <div class="source">
        <strong>{{ link.name }} · {{ link.owner }}</strong>
        <span>{{ monthName(row.month) }}</span>
        <div>{{ $t('expectedLabel') }} <b>{{ budgetMoney(link.expected_cents) }}</b>
          <button type="button" :disabled="saving || conflict" @click="emit('edit')">{{ $t('editPlan') }}</button>
        </div>
      </div>
      <label>{{ $t('receivedLabelText') }}
        <input v-model="text" autofocus required class="wt-field" inputmode="decimal" :disabled="saving || conflict"
          @focus="($event.target as HTMLInputElement).select()" @input="error = ''" />
      </label>
      <p v-if="difference" class="delta" role="status">
        {{ $t(difference > 0 ? 'moreThanExpected' : 'lessThanExpected', { amount: budgetMoney(Math.abs(difference)) }) }}
      </p>
      <p>{{ $t('updatesBalancesAndBudgetFor') }} {{ monthName(row.month) }} {{ $t('onlyFutureAmountsStayTheSame') }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="emit('close')" />
      <Button v-if="conflict" :label="$t('reloadBudget')" @click="emit('reload')" />
      <Button v-else type="submit" form="receipt-form" :label="received ? $t('saveAmount') : $t('markReceived')" :loading="saving" />
    </template>
  </Dialog>
</template>

<style scoped>
form, label, .source { display: grid; min-width: 0; gap: .8rem; }
label, .source { gap: .38rem; }
.source { background: var(--wt-selected); padding: .9rem; border-radius: var(--wt-radius); overflow-wrap: anywhere; }
.source > div { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; margin-top: .5rem; }
.source button { color: var(--wt-accent); margin-left: auto; font-weight: 600; padding: .2rem; }
.source button:enabled:hover { text-decoration: underline; }
strong, label, b { font-weight: 600; }
input { font-size: 1.15rem; width: 100%; }
span, p { font-size: .86rem; color: var(--wt-text-muted); margin: 0; }
.delta { color: var(--wt-text); font-weight: 550; }
[role=alert] { color: var(--wt-danger); }
</style>
