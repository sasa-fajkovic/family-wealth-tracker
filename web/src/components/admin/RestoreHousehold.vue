<script setup lang="ts">
import { tr } from '../../i18n'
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
  [tr('people'), 'people'], [tr('categories'), 'categories'], [tr('householdItems'), 'accounts'],
  [tr('balanceIncomeEntries'), 'entries'], [tr('budgetItems'), 'budget_items'],
  [tr('pockets'), 'pockets'], [tr('pocketMovements'), 'movements'],
] as const

const otherChanges = {
  budget_categories: tr('budgetCategories'),
  origins: tr('planSources'),
  scenario: tr('whatIfPlan'),
  activity: tr('recordedActivity'),
}

function describe({ added, removed, updated }: RestoreChange) {
  return [added && tr('restoreAdded', { added }), updated && tr('restoreUpdated', { updated }), removed && tr('restoreRemoved', { removed })].filter(Boolean).join(' · ')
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
    error.value = e instanceof ApiError ? e.message : tr('couldNotReadTheBackupTryAgain')
  } finally {
    checking.value = false
  }
}

async function restore() {
  const checked = preview.value
  if (!checked || checked.identical || applying.value || backup.value) return
  if (!await confirmDanger({
    title: tr('replaceTheEntireHousehold'),
    message: tr('restoreHouseholdDetails', { name: props.file.name }),
    action: tr('replaceHousehold'),
  }) || preview.value !== checked) return
  applying.value = true
  error.value = ''
  try {
    const result = await restoreHousehold(props.file, checked.revision)
    backup.value = result.backup
    emit('imported')
  } catch (e) {
    preview.value = undefined
    error.value = e instanceof ApiError ? e.message : tr('couldNotConfirmTheRestoreCheckTheHousehold')
  } finally {
    applying.value = false
  }
}

onMounted(inspect)
</script>

<template>
  <Dialog visible modal :draggable="false" :closable="!applying" :close-on-escape="!applying" :dismissable-mask="!applying"
    :style="{ width: '100%', maxWidth: '34rem' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    :header="backup ? $t('householdRestored') : $t('reviewBackup')" @update:visible="v => !v && !applying && emit('close')">
    <div class="restore-content">
      <div v-if="backup" class="file-summary done" role="status">
        <CircleCheck aria-hidden="true" />
        <div>{{ $t('plansPeopleAndBalancesWereRestoredTogetherA') }}<strong>{{ backup }}</strong></div>
      </div>
      <template v-else>
        <div class="file-summary">
          <FileJson aria-hidden="true" />
          <div><strong>{{ file.name }}</strong>
            <span v-if="preview">{{ $t('saved') }} {{ formatDateTime(preview.created_at) }}</span>
          </div>
        </div>
        <p v-if="checking" role="status">{{ $t('checkingYourBackup') }}</p>
        <Message v-else-if="error" severity="error">{{ error }}</Message>
        <template v-else-if="preview">
          <table>
            <thead><tr><th scope="col">{{ $t('household') }}</th><th scope="col">{{ $t('now') }}</th><th scope="col">{{ $t('backupLabel') }}</th></tr></thead>
            <tbody>
              <tr v-for="[label, key] in rows" :key="key">
                <th scope="row">{{ label }}<small>{{ describe(preview.changes[key]) }}</small></th>
                <td>{{ preview.current[key] }}</td>
                <td :class="{ change: describe(preview.changes[key]) }">{{ preview.incoming[key] }}</td>
              </tr>
              <tr v-if="preview.current.has_scenario || preview.incoming.has_scenario">
                <th scope="row">{{ $t('whatIfPlanLabel') }}</th>
                <td>{{ preview.current.has_scenario ? $t('yes') : $t('no') }}</td>
                <td>{{ preview.incoming.has_scenario ? $t('yes') : $t('no') }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="preview.other_changes.length">{{ $t('includesChangesTo') }} {{ preview.other_changes.map(key => otherChanges[key]).join(', ') }}.</p>
          <p>{{ $t('backupHistory') }} <strong>{{ coverage(preview.incoming) }}</strong></p>
          <Message v-if="preview.identical" severity="success">{{ $t('thisBackupMatchesYourHouseholdNoChangesNeeded') }}</Message>
          <p v-else class="notice">{{ $t('thisReplacesAllHouseholdDataACopyIs') }}</p>
        </template>
      </template>
    </div>
    <template #footer>
      <Button :label="backup || preview?.identical ? $t('done') : $t('cancel')" severity="secondary" outlined :disabled="applying" @click="emit('close')" />
      <Button v-if="error" :label="$t('checkAgain')" @click="inspect" />
      <Button v-else-if="preview && !preview.identical && !backup" :label="$t('restoreHousehold')" severity="danger" :loading="applying" @click="restore" />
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
