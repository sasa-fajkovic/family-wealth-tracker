<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import { getReceipts, uploadReceipt } from '../api/client'
import ReceiptEditor from '../components/receipts/ReceiptEditor.vue'
import '../components/review/review.css'
import PageShell from '../components/ui/PageShell.vue'
import type { ReceiptState } from '../types/receipts'
import { amountInput } from '../utils/budget'

const state = shallowRef<ReceiptState>()
const id = ref('')
const active = computed(() => state.value?.receipts.find(r => r.id === id.value))
const picked = shallowRef<File>()
const input = ref<HTMLInputElement>()
const error = ref('')
const message = ref('')
const busy = ref(false)
const filter = ref('all')
const version = ref(0)
const caption = (r: { filename: string; id: string }) => r.filename + ' · ' + r.id.slice(0, 8)
const rows = computed(() => (state.value?.receipts ?? []).filter(r => filter.value === 'all' || (filter.value === 'queue' ? !r.reviewed : r.reviewed && !r.link)))
async function load() {
  busy.value = true
  error.value = ''
  try { state.value = await getReceipts(); version.value++ }
  catch (e) { error.value = e instanceof Error ? e.message : 'Could not load receipts.' }
  finally { busy.value = false }
}
onMounted(load)
function pick(event: Event) { picked.value = (event.target as HTMLInputElement).files?.[0]; message.value = ''; error.value = '' }
async function upload() {
  const file = picked.value
  if (!file || busy.value) return
  error.value = ''
  message.value = ''
  if (file.size > 8 * 1024 * 1024) { error.value = 'Choose a receipt no larger than 8 MiB.'; return }
  busy.value = true
  try {
    const result = await uploadReceipt(file)
    state.value = await getReceipts()
    message.value = result.duplicate ? 'These exact bytes are already in your receipt queue. Existing corrections were kept.' : 'Original saved to your private receipt queue.'
    picked.value = undefined
    id.value = result.id
  } catch (e) { error.value = e instanceof Error ? e.message : 'Could not add the original.' }
  finally { busy.value = false }
}
async function close(saved?: ReceiptState) {
  if (saved) { state.value = saved; message.value = 'Receipt review saved.' }
  else message.value = ''
  const previous = id.value
  id.value = ''
  await nextTick()
  const button = document.getElementById('review-' + previous)
  const focusTarget = button ?? input.value
  focusTarget?.focus()
}
</script>

<template>
  <PageShell>
    <main class="max-w-5xl mx-auto">
      <p v-if="message" role="status" class="review-note">{{ message }}</p>
      <p v-if="error" role="alert" class="review-error">{{ error }} <Button v-if="!active && !picked" text label="Retry receipts" @click="load" /></p>
      <ReceiptEditor v-if="active && state" :key="active.id + version" :revision="state.revision" :receipt="active" @close="close()" @saved="close" @reload="load" />
      <template v-else>
        <h1 class="text-2xl font-semibold mt-0 mb-4">Receipts</h1>
        <section class="wt-card p-4 mb-4" aria-label="Add receipt">
          <form class="review-form" @submit.prevent="upload">
            <label>Receipt original <input ref="input" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" :disabled="busy" @change="pick"></label>
            <p class="review-note m-0">PDF, PNG or JPEG up to 8 MiB. This instance stores the original privately and extracts suggested details locally.</p>
            <div><Button type="submit" label="Add original" :loading="busy && !!picked" :disabled="!picked || busy" /></div>
          </form>
          <details class="mt-3 review-note">
            <summary>Back up receipt originals</summary>
            <p>Stop the instance and back up its entire data volume, including receipt-originals, database.yaml and datapoints.csv. Restore those files together. Admin export contains the metadata only.</p>
          </details>
        </section>
        <section class="wt-card p-4" aria-label="Receipt queue">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h2 class="text-lg m-0 font-semibold">Receipt queue</h2>
            <label class="review-field">Show receipts <select v-model="filter"><option value="all">All receipts</option><option value="queue">Awaiting review</option><option value="unmatched">Reviewed and unmatched</option></select></label>
          </div>
          <p v-if="!state && busy" role="status">Loading receipts…</p>
          <p v-else-if="state && !rows.length" class="review-note">No receipts {{ filter === 'all' ? 'added yet.' : 'in this view.' }}</p>
          <article v-for="r in rows" :key="r.id" class="flex flex-wrap items-center justify-between gap-2 border-t py-3">
            <div class="review-break min-w-0"><strong>{{ r.fields.merchant ?? r.filename }}</strong>
              <div class="review-note">{{ caption(r) }}</div>
              <div class="review-note">{{ r.fields.date ?? 'Date unknown' }} · {{ r.fields.amount_cents === null ? 'Amount unknown' : amountInput(r.fields.amount_cents) + ' ' + (r.fields.currency ?? '(currency unknown)') }}</div>
              <small>{{ !r.reviewed ? 'Awaiting review' : r.link ? 'Linked ' + r.link.kind : 'Reviewed · Unmatched' }}{{ r.fields.category ? ' · ' + r.fields.category : '' }}</small>
            </div>
            <Button :id="'review-' + r.id" label="Review" outlined :aria-label="'Review ' + (r.fields.merchant ?? r.filename) + ' ' + (r.fields.date ?? '') + ' ' + caption(r)" :disabled="busy" @click="message = ''; id = r.id" />
          </article>
        </section>
      </template>
    </main>
  </PageShell>
</template>

<style>
.receipt-link { color: var(--p-primary-color); text-decoration: underline; display: inline-flex; align-items: center; min-height: 44px; }
</style>
