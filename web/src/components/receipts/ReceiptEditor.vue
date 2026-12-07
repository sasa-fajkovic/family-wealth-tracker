<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import Button from 'primevue/button'
import { ApiError, previewReceipt, saveReceipt } from '../../api/client'
import type { Movement, Receipt, ReceiptEdit, ReceiptFields, ReceiptPreview, ReceiptState } from '../../types/receipts'
import { amountInput, budgetMoney, inputCents } from '../../utils/budget'

const props = defineProps<{ receipt: Receipt; revision: string }>()
const emit = defineEmits<{ close: []; saved: [ReceiptState]; reload: [] }>()
const original = props.receipt
const initial = original.fields
const merchant = ref(initial.merchant ?? '')
const date = ref(initial.date ?? '')
const amount = ref(initial.amount_cents === null ? '' : amountInput(initial.amount_cents))
const currency = ref(initial.currency ?? '')
const kind = ref(initial.kind)
const category = ref(initial.category ?? '')
const rule = ref<ReceiptEdit['rule']>('keep')
const search = ref('')
const selected = shallowRef<Movement | null>(original.link)
const confirmDifference = ref(false)
const preview = shallowRef<ReceiptPreview>()
const busy = ref(false)
const stale = ref(false)
const error = ref('')
const previewError = ref('')
const refresh = ref(0)
const heading = ref<HTMLElement>()
onMounted(() => heading.value?.focus())
const fields = computed<ReceiptFields>(() => ({
  merchant: merchant.value.trim() || null, date: date.value || null, amount_cents: amount.value.trim() ? inputCents(amount.value) : null,
  currency: currency.value.trim().toUpperCase() || null, kind: kind.value, category: category.value.trim() || null,
}))
const compatible = computed(() => currency.value.trim().toUpperCase() === 'EUR' && kind.value !== 'unknown' && amount.value.trim() !== '')
const difference = computed(() => {
  try { return !!selected.value && selected.value.amount_cents !== fields.value.amount_cents } catch { return false }
})
const identity = (m: Movement) => m.ref.kind + '/' + m.ref.id
const paymentCaption = (m: Movement) => [m.label, m.date, m.account ?? 'manual', budgetMoney(m.amount_cents), m.ref.id.slice(-8)].join(' · ')
const linkChanged = computed(() => preview.value?.link_changed ?? false)
watch([amount, currency, kind, selected], () => { confirmDifference.value = false })
watch([merchant, date, amount, currency, kind, category, search, refresh], (_, __, invalidate) => {
  const controller = new AbortController()
  preview.value = undefined
  previewError.value = ''
  const timer = setTimeout(async () => {
    try {
      const result = await previewReceipt(original.id, fields.value, search.value, controller.signal)
      if (!controller.signal.aborted) preview.value = result
    } catch (e) { if (!controller.signal.aborted) previewError.value = e instanceof Error ? e.message : 'Preview unavailable.' }
  }, 200)
  invalidate(() => { clearTimeout(timer); controller.abort() })
}, { immediate: true })
async function save() {
  if (busy.value || stale.value || !preview.value) return
  busy.value = true
  error.value = ''
  try {
    const next = await saveReceipt(original.id, { revision: props.revision, fields: fields.value, link: selected.value?.ref ?? null, rule: rule.value, confirm_difference: confirmDifference.value })
    emit('saved', next)
  } catch (e) {
    stale.value = e instanceof ApiError && e.status === 409
    error.value = e instanceof Error ? e.message : 'Could not save your receipt.'
  } finally { busy.value = false }
}
const methods = { 'pdf-text': 'PDF text', 'image-ocr': 'Image OCR', 'pdf-ocr': 'Scanned PDF OCR', manual: 'Manual entry' }
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <Button label="Back to receipts" icon="pi pi-arrow-left" text :disabled="busy" @click="emit('close')" />
    <h1 ref="heading" tabindex="-1" class="text-2xl font-semibold mt-3 mb-1">Review receipt</h1>
    <div class="flex flex-wrap gap-3 items-center mb-3 review-break">
      <span>{{ original.filename }} · {{ methods[original.extraction.method] }}</span>
      <a :href="'/api/v1/receipts/' + original.id + '/original'" download class="receipt-link">Download original</a>
    </div>
    <details class="wt-card p-3 mb-3">
      <summary>Extracted evidence</summary>
      <p v-for="note in original.extraction.notes" :key="note" class="review-note">{{ note }}</p>
      <pre v-if="original.extraction.excerpt" class="whitespace-pre-wrap review-break text-sm">{{ original.extraction.excerpt }}</pre>
      <p v-else class="review-note">No readable text was extracted.</p>
    </details>
    <form class="wt-card p-4" @submit.prevent="save">
      <fieldset :disabled="busy || stale" class="review-form border-0 m-0 p-0 min-w-0">
        <h2 class="text-lg font-semibold m-0">Receipt details</h2>
        <p class="review-note m-0">Correct the extracted details. Leave uncertain fields blank.</p>
        <div class="grid sm:grid-cols-2 gap-3">
          <label>Merchant <input v-model="merchant" maxlength="160"></label>
          <label>Receipt date <input v-model="date" type="date"></label>
          <label>Receipt amount <input v-model="amount" inputmode="decimal" placeholder="0.00"></label>
          <label>Currency code <input v-model="currency" maxlength="3" pattern="[A-Za-z]{3}" placeholder="EUR"></label>
          <label>Receipt kind <select v-model="kind"><option value="unknown">Unknown</option><option value="purchase">Purchase</option><option value="refund">Refund</option></select></label>
          <label>Receipt category <input v-model="category" maxlength="160"></label>
        </div>
        <div v-if="preview?.category_rule" class="review-note">Saved rule for {{ preview.category_rule.merchant }} suggests {{ preview.category_rule.category }}.
          <Button text label="Use suggested category" @click="category = preview!.category_rule!.category" />
        </div>
        <label>Reusable merchant rule
          <select v-model="rule"><option value="keep">Leave rules unchanged</option><option value="remember" :disabled="!merchant.trim() || !category.trim()">Remember this merchant and category</option><option value="forget" :disabled="!merchant.trim()">Remove this merchant’s rule</option></select>
        </label>
        <div v-if="preview?.near_duplicates.length" class="wt-card p-3" role="status">
          <strong>Possible duplicate originals</strong>
          <p v-for="other in preview.near_duplicates" :key="other.id" class="review-note my-1">{{ other.label }} · {{ other.date ?? 'Unknown date' }} · {{ other.reasons.join(' · ') }}</p>
        </div>
        <h2 class="text-lg font-semibold mb-0 mt-1">Payment link</h2>
        <p class="review-note m-0">Link an existing payment or refund. Saving a receipt leaves spending totals unchanged.</p>
        <div v-if="linkChanged" class="review-error">
          <template v-if="preview?.linked_current">
            <p class="m-0">The linked payment changed. Its current details are {{ paymentCaption(preview.linked_current) }}.</p>
            <Button text label="Use current payment" @click="selected = preview!.linked_current" />
          </template>
          <p v-else class="m-0">The linked payment is unavailable. Select another payment or leave this receipt unmatched.</p>
        </div>
        <div class="wt-card p-3" aria-live="polite">
          <strong>{{ selected ? 'Selected payment' : 'Unmatched receipt' }}</strong>
          <template v-if="selected"><p class="review-note my-1">{{ selected.label }} · {{ selected.date }} · {{ budgetMoney(selected.amount_cents) }}</p>
            <Button text label="Leave unmatched" @click="selected = null" />
          </template>
        </div>
        <template v-if="compatible">
          <label>Search confirmed payments <input v-model="search" maxlength="160" placeholder="Merchant, date, account or category"></label>
          <p v-if="!preview && !previewError" role="status" class="review-note m-0">Checking matches…</p>
          <div v-for="m in preview?.movements" :key="identity(m)" class="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
            <div class="review-break min-w-0">
              <strong>{{ m.label }}</strong> · {{ budgetMoney(m.amount_cents) }}
              <div class="review-note">{{ m.kind === 'refund' ? 'Refund' : 'Payment' }} · {{ m.date }} · {{ m.account ?? 'Manual entry' }} · {{ m.category }}</div>
              <small v-if="m.other_receipt_count" class="block">Already linked to {{ m.other_receipt_count }} other {{ m.other_receipt_count === 1 ? 'receipt' : 'receipts' }}.</small>
              <small>{{ m.reasons.join(' · ') || 'Search result' }} · {{ m.ref.id.slice(-8) }}</small>
            </div>
            <Button :label="selected && identity(selected) === identity(m) && !linkChanged ? 'Selected' : 'Select payment'" :aria-label="'Select payment ' + paymentCaption(m)" outlined @click="selected = m" />
          </div>
          <p v-if="preview && !preview.movements.length" class="review-note m-0">No matching confirmed payments. Try another search or leave unmatched.</p>
        </template>
        <p v-else class="review-note m-0">Matching requires a EUR amount and a purchase or refund. Other currencies can be saved unmatched.</p>
        <label v-if="difference && compatible" class="!flex items-center gap-2"><input v-model="confirmDifference" type="checkbox"> I confirm the receipt and payment amounts differ.</label>
      </fieldset>
      <div v-if="previewError" class="review-error mt-3" role="alert">{{ previewError }} <Button text label="Retry preview" @click="refresh++" /></div>
      <p v-if="error" class="review-error" role="alert">{{ error }}</p>
      <div class="flex flex-wrap gap-2 mt-4">
        <Button v-if="stale" label="Reload saved receipt" @click="emit('reload')" />
        <Button v-else type="submit" label="Save receipt review" :loading="busy" :disabled="!preview || busy || (selected !== null && (!compatible || selected.kind !== kind || (difference && !confirmDifference) || (linkChanged && selected === original.link)))" />
        <Button text label="Cancel" :disabled="busy" @click="emit('close')" />
      </div>
    </form>
  </div>
</template>
