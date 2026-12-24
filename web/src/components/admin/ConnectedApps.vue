<script setup lang="ts">
import { computed, ref } from 'vue'
import { Bot } from '@lucide/vue'
import Button from 'primevue/button'
import type { AppConnection } from '../../../../contracts/account'
import { ApiError, disconnectApp } from '../../api/client'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { tr } from '../../i18n'
import { formatDateTime } from '../../utils/format'

const props = defineProps<{ address: string | null; ready: boolean }>()
const connections = defineModel<AppConnection[]>({ required: true })

const confirmDanger = useDangerConfirm()
const connecting = ref(false)
const copied = ref(false)
const busy = ref<string | null>(null)
const failure = ref<string | null>(null)

const { protocol, hostname, origin } = window.location
const problem = computed(() => {
  if (props.address === `${origin}/mcp`) return null
  const plain = protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  return plain ? tr('appSignInNeedsHttps') : tr('proxyHidesTheAddress')
})
const commands = computed(() => [
  { app: 'Claude Code', text: `claude mcp add --scope user --transport http wealthtrack ${props.address}\nclaude mcp login wealthtrack` },
  { app: 'Codex', text: `codex mcp add wealthtrack --url ${props.address}` },
])

async function copyAddress() {
  await navigator.clipboard.writeText(props.address!)
  copied.value = true
}

async function disconnect({ id, name }: AppConnection) {
  failure.value = null
  if (busy.value || !await confirmDanger({ title: tr('disconnectNamed', { name }), message: tr('theAppLosesAccessImmediately'), action: tr('disconnect') })) return
  busy.value = id
  try {
    await disconnectApp(id)
    connections.value = connections.value.filter(connection => connection.id !== id)
  } catch (error) {
    failure.value = error instanceof ApiError ? error.message : tr('unexpectedError')
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <section aria-labelledby="ai-apps-heading" class="wt-card">
    <div class="flex flex-wrap items-center gap-3 mb-1">
      <h2 id="ai-apps-heading" class="text-base font-semibold"><Bot />{{ $t('aiApps') }}</h2>
      <Button size="small" outlined severity="secondary" class="ml-auto" :disabled="!ready" :aria-expanded="connecting"
        :label="connecting ? $t('close') : $t('connectAnApp')" @click="connecting = !connecting" />
    </div>
    <p class="text-sm">{{ $t('letAiAppsUseYourData') }}</p>

    <div v-if="connecting" class="mt-4 text-sm">
      <p v-if="problem" role="status">{{ problem }}</p>
      <div v-else class="flex flex-col gap-3">
        <div>
          <label for="mcp-address" class="mb-1 block">{{ $t('addressForTheApp') }}</label>
          <div class="flex gap-2">
            <input id="mcp-address" :value="address" readonly class="wt-field min-w-0 flex-1 font-mono text-xs" @focus="($event.target as HTMLInputElement).select()" />
            <Button :label="copied ? $t('copied') : $t('copy')" :icon="copied ? 'pi pi-check' : 'pi pi-copy'" severity="secondary" size="small" @click="copyAddress" />
          </div>
        </div>
        <div v-for="{ app, text } in commands" :key="app">
          <p class="mb-1">{{ app }}</p>
          <pre class="wt-field text-xs whitespace-pre-wrap break-words" :aria-label="app" tabindex="0">{{ text }}</pre>
        </div>
        <p>{{ $t('claudeAndChatGPTOnTheWeb') }}</p>
        <p>{{ $t('theAppOpensAPageHere') }}</p>
      </div>
    </div>

    <p v-if="failure" role="alert" class="text-xs text-red-600 mt-3">{{ failure }}</p>
    <div v-if="connections.length" class="wt-admin-table mt-4">
      <table :aria-label="$t('connectedApps')">
        <thead>
          <tr>
            <th>{{ $t('name') }}</th>
            <th>{{ $t('access') }}</th>
            <th>{{ $t('connectedOn') }}</th>
            <th>{{ $t('lastUsed') }}</th>
            <th><span class="sr-only">{{ $t('actions') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in connections" :key="row.id">
            <td class="wt-cell-main">
              <p class="wt-admin-name">{{ row.name }}</p>
              <p class="wt-admin-meta">{{ row.host ?? $t('appOnAComputer') }}</p>
            </td>
            <td>{{ row.access === 'write' ? $t('readAndChange') : $t('readOnly') }}</td>
            <td :data-label="$t('connectedOn')">{{ formatDateTime(row.created_at) }}</td>
            <td :data-label="$t('lastUsed')">{{ row.last_used_at ? formatDateTime(row.last_used_at) : $t('never') }}</td>
            <td class="wt-cell-actions">
              <div class="wt-admin-actions">
                <Button icon="pi pi-trash" text size="small" severity="danger" :loading="busy === row.id" :aria-label="$t('disconnectAppNamed', { name: row.name })" @click="disconnect(row)" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
