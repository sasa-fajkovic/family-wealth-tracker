<script setup lang="ts">
import { tr } from '../../i18n'
import { ref } from 'vue'
import { Archive, CalendarDays, ChartNoAxesCombined, ChevronRight, Download, FileSpreadsheet, FileText, Users } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { ApiError, downloadHousehold } from '../../api/client'
import { lazyPart } from '../../router'

const RestoreHousehold = lazyPart(() => import('./RestoreHousehold.vue'), () => { selected.value = undefined })
const emit = defineEmits<{ legacy: [], imported: [] }>()
const saving = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()
const selected = ref<File>()

async function download() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const file = await downloadHousehold()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = `household-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : tr('couldNotDownloadYourBackupTryAgain')
  } finally {
    saving.value = false
  }
}

function chooseFile() {
  const file = input.value?.files?.[0]
  if (!file || !input.value) return
  input.value.value = ''
  error.value = ''
  if (!file.name.toLowerCase().endsWith('.json')) {
    error.value = tr('chooseAJSONBackupToImportAYAML')
    return
  }
  selected.value = file
}
</script>

<template>
  <div class="backup-tools">
    <h2><Archive aria-hidden="true" />{{ $t('householdBackup') }}</h2>
    <p>{{ $t('saveYourHouseholdInOneFileKeepIt') }}</p>
    <div class="includes">
      <span><Users />{{ $t('people') }}</span>
      <span><CalendarDays />{{ $t('plansPockets') }}</span>
      <span><ChartNoAxesCombined />{{ $t('balances') }}</span>
    </div>
    <div class="actions">
      <Button :label="$t('downloadBackup')" icon="pi pi-download" outlined severity="secondary" :loading="saving" @click="download" />
      <Button :label="$t('restore')" icon="pi pi-upload" outlined severity="secondary" @click="input?.click()" />
      <input ref="input" type="file" accept=".json,application/json" hidden :aria-label="$t('chooseHouseholdBackup')" @change="chooseFile">
    </div>
    <Message v-if="error" severity="error">{{ error }}</Message>
    <details>
      <summary><ChevronRight aria-hidden="true" />{{ $t('individualFiles') }}</summary>
      <a href="/api/v1/export/database" download="database.yaml"><FileText />{{ $t('householdPlans') }} <small>YAML</small><Download /></a>
      <a href="/api/v1/export/datapoints" download="datapoints.csv"><FileSpreadsheet />{{ $t('balanceHistory') }} <small>CSV</small><Download /></a>
      <button type="button" class="legacy" @click="emit('legacy')">{{ $t('importAYAMLOrCSVFile') }}</button>
    </details>
    <RestoreHousehold v-if="selected" :file="selected" @close="selected = undefined" @imported="emit('imported')" />
  </div>
</template>

<style scoped>
.backup-tools { display: flex; flex-direction: column; min-width: 0; gap: .9rem; }
h2, .actions, .includes, .includes span, summary, a { display: flex; align-items: center; gap: .6rem; }
h2 { font-size: 1.15rem; font-weight: 700; }
h2 svg { color: var(--wt-positive); }
p, small { color: var(--wt-text-muted); font-size: .875rem; line-height: 1.55; }
.actions, .includes { flex-wrap: wrap; }
.includes { gap: .45rem; }
.includes span { gap: .42rem; background: color-mix(in srgb,var(--chart-in) 10%,var(--wt-surface)); font-size: .8rem; font-weight: 600; padding: .6rem .72rem; border-radius: var(--wt-radius); }
.includes span:nth-child(1) { background: color-mix(in srgb,var(--chart-fund) 10%,var(--wt-surface)); }
.includes span:nth-child(2) { background: var(--wt-hover); }
.includes svg { color: var(--wt-positive); }
.includes span:nth-child(1) svg { color: color-mix(in srgb,var(--chart-fund) 70%,var(--wt-text)); }
.includes span:nth-child(2) svg { color: var(--wt-accent); }
.actions { margin-top: auto; }
details { border-top: 1px solid var(--wt-surface-border); padding-top: .6rem; font-size: .84rem; }
summary, .legacy { cursor: pointer; color: var(--wt-accent); font-weight: 600; min-height: 2rem; }
summary { width: fit-content; gap: .25rem; list-style: none; }
summary::-webkit-details-marker { display: none; }
details[open] summary svg { transform: rotate(90deg); }
summary:hover, .legacy:hover { text-decoration: underline; }
a { padding: .72rem .5rem; border-radius: var(--wt-radius); font-weight: 600; }
a:hover { background: var(--wt-hover); }
a svg { color: var(--wt-accent); flex-shrink: 0; }
small { font-weight: 500; margin-left: auto; font-size: .75rem; }
@media (max-width: 435px) {
  .includes { gap: .35rem; display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); }
  .includes span { font-size: .76rem; flex-direction: column; text-align: center; line-height: 1.35; padding: .55rem .18rem; }
  .actions > button { flex-grow: 1; }
  a { gap: .4rem; padding-inline: .1rem; }
}
</style>
