<script setup lang="ts">
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { onMounted, ref } from 'vue'
import { CircleCheck, FileJson } from '@lucide/vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { ApiError, previewHousehold, restoreHousehold } from '../../api/client'
import type { HouseholdContents, RestoreChange, RestorePreview } from '../../../../contracts/backup'
import { formatDateTime, formatShortMonth } from '../../utils/format'

const confirmDanger = useDangerConfirm()
const props = defineProps<{ file: File }>()
const emit = defineEmits<{ close: [], imported: [] }>()
const checking = ref(false)
const applying = ref(false)
const preview = ref<RestorePreview>()
const backup = ref('')
const error = ref('')
const rows = [
  ['People', 'people'], ['Categories', 'categories'], ['Assets, debts & income', 'accounts'],
  ['Balance & income entries', 'entries'], ['Budget items', 'budget_items'],
  ['Pockets', 'pockets'], ['Pocket movements', 'movements'],
] as const

const otherChanges = {
  budget_categories: 'budget categories',
  origins: 'plan sources',
  scenario: 'what-if plan',
  activity: 'recorded activity',
}

function describe({ added, removed, updated }: RestoreChange) {
  return [added && `${added} added`, updated && `${updated} edited`, removed && `${removed} removed`].filter(Boolean).join(' · ')
}

function coverage(data: HouseholdContents) {
  if (!data.first_month || !data.last_month) return '—'
  if (data.first_month === data.last_month) return formatShortMonth(data.first_month)
  return [data.first_month, data.last_month].map(formatShortMonth).join(' – ')
}

async function inspect() {
  checking.value = true
  error.value = ''
  try {
    preview.value = await previewHousehold(props.file)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Could not read the backup. Try again.'
  } finally {
    checking.value = false
  }
}

async function restore() {
  const checked = preview.value
  if (!checked || checked.identical || applying.value || backup.value) return
  if (!await confirmDanger({
    title: 'Replace the entire household?',
    message: `Restoring “${props.file.name}” replaces people, items, balances and budgets. The app will save a copy of the current household first.`,
    action: 'Replace household',
  }) || preview.value !== checked) return
  applying.value = true
  error.value = ''
  try {
    const result = await restoreHousehold(props.file, checked.revision)
    backup.value = result.backup
    emit('imported')
  } catch (e) {
    preview.value = undefined
    error.value = e instanceof ApiError ? e.message : 'Could not confirm the restore. Check the household again.'
  } finally {
    applying.value = false
  }
}

onMounted(inspect)
</script>

<template>
  <Dialog visible modal :draggable="false" :closable="!applying" :close-on-escape="!applying" :dismissable-mask="!applying"
    :style="{ width: '100%', maxWidth: '34rem' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    :header="backup ? 'Household restored' : 'Review backup'" @update:visible="v => !v && !applying && emit('close')">
    <div class="restore-content">
      <div v-if="backup" class="file-summary done" role="status">
        <CircleCheck aria-hidden="true" />
        <div>Plans, people and balances were restored together. A copy of the previous household is in the app’s data folder.<strong>{{ backup }}</strong></div>
      </div>
      <template v-else>
        <div class="file-summary">
          <FileJson aria-hidden="true" />
          <div><strong>{{ file.name }}</strong>
            <span v-if="preview">Saved {{ formatDateTime(preview.created_at) }}</span>
          </div>
        </div>
        <p v-if="checking" role="status">Checking your backup…</p>
        <Message v-else-if="error" severity="error">{{ error }}</Message>
        <template v-else-if="preview">
          <table>
            <thead><tr><th scope="col">Household</th><th scope="col">Now</th><th scope="col">Backup</th></tr></thead>
            <tbody>
              <tr v-for="[label, key] in rows" :key="key">
                <th scope="row">{{ label }}<small>{{ describe(preview.changes[key]) }}</small></th>
                <td>{{ preview.current[key] }}</td>
                <td :class="{ change: describe(preview.changes[key]) }">{{ preview.incoming[key] }}</td>
              </tr>
              <tr v-if="preview.current.has_scenario || preview.incoming.has_scenario">
                <th scope="row">What-if plan</th>
                <td>{{ preview.current.has_scenario ? 'Yes' : 'No' }}</td>
                <td>{{ preview.incoming.has_scenario ? 'Yes' : 'No' }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="preview.other_changes.length">Includes changes to {{ preview.other_changes.map(key => otherChanges[key]).join(', ') }}.</p>
          <p>Backup history <strong>{{ coverage(preview.incoming) }}</strong></p>
          <Message v-if="preview.identical" severity="success">This backup matches your household. No changes needed.</Message>
          <p v-else class="notice">This replaces all household data. A copy is saved first. Your sign-in and API keys stay the same.</p>
        </template>
      </template>
    </div>
    <template #footer>
      <Button :label="backup || preview?.identical ? 'Done' : 'Cancel'" severity="secondary" outlined :disabled="applying" @click="emit('close')" />
      <Button v-if="error" label="Check again" @click="inspect" />
      <Button v-else-if="preview && !preview.identical && !backup" label="Restore household" severity="danger" :loading="applying" @click="restore" />
    </template>
  </Dialog>
</template>

<style scoped>
.restore-content { display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; font-size: .88rem; line-height: 1.5; overflow-wrap: anywhere; }
.file-summary { display: flex; align-items: center; gap: .8rem; color: var(--wt-text-muted); }
.file-summary strong { display: block; color: var(--wt-text); }
.file-summary svg { color: var(--wt-accent); min-width: 1.65rem; height: 1.65rem; }
.done svg { color: var(--wt-positive); }
table { font-variant-numeric: tabular-nums; width: 100%; }
td, th { text-align: right; padding: .33rem .4rem; border-bottom: 1px solid var(--wt-surface-border); }
th:first-child { text-align: left; }
tbody th { font-weight: 500; }
th small { display: block; color: var(--wt-accent); font-weight: 600; font-size: .79rem; }
.change { color: var(--wt-accent); font-weight: 700; background: var(--wt-selected); }
.notice { color: var(--wt-text-muted); }
@media (max-width: 390px) {
  td, th { padding: .28rem .14rem; font-size: .81rem; }
}
</style>
