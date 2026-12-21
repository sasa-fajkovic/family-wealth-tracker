<script setup lang="ts">
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../../../../server/src/shared/password'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { computed, ref } from 'vue'
import { KeyRound, Lock } from '@lucide/vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import {
  ApiError, changePassword, createApiKey, getAccount, getApiKeys, revokeApiKey,
  type ApiKeyAccess, type ApiKeyGroup, type ApiKeyRequest, type ApiKeySummary,
} from '../../api/client'
import { formatDateTime } from '../../utils/format'
import EmptyState from '../ui/EmptyState.vue'

const confirmDanger = useDangerConfirm()
const accessOptions: { label: string; value: ApiKeyAccess }[] = [
  { label: 'Read only', value: 'read' },
  { label: 'Full access', value: 'full' },
  { label: 'Custom', value: 'custom' },
]
const groupLabels: Record<ApiKeyGroup, string> = {
  read: 'Read',
  balances: 'Balances',
  setup: 'Setup',
  budget: 'Budget',
  review: 'Review',
  planning: 'Planning',
}
const groupOptions: { value: ApiKeyGroup; description: string }[] = [
  { value: 'balances', description: 'Record, correct and delete monthly balances.' },
  { value: 'setup', description: 'Add, change and delete people, categories and assets.' },
  { value: 'budget', description: 'Edit the budget plan.' },
  { value: 'review', description: 'Edit the month review and import bank statements.' },
  { value: 'planning', description: 'Save the planning scenario.' },
]

const username = ref('')
const keys = ref<ApiKeySummary[]>([])
const loading = ref(true)
const loadError = ref<string | null>(null)

const currentPassword = ref('')
const newPassword = ref('')
const repeatPassword = ref('')
const passwordSaving = ref(false)
const passwordError = ref<string | null>(null)
const passwordChanged = ref(false)
const editingPassword = ref(false)
const managingKeys = ref(false)

function togglePassword() {
  currentPassword.value = ''
  newPassword.value = ''
  repeatPassword.value = ''
  passwordChanged.value = false
  passwordError.value = null
  editingPassword.value = !editingPassword.value
}

const createVisible = ref(false)
const keyName = ref('')
const keyAccess = ref<ApiKeyAccess>('read')
const keyGroups = ref<ApiKeyGroup[]>([])
const creating = ref(false)
const createError = ref<string | null>(null)
const createdKey = ref<string | null>(null)
const copied = ref(false)

const revoking = ref<ApiKeySummary | null>(null)
const revokeBusy = ref(false)
const revokeError = ref<string | null>(null)

const origin = window.location.origin
const exampleCommand = computed(() => `curl -H "Authorization: Bearer ${createdKey.value ?? '<key>'}" ${origin}/api/v1/summary`)
const mcpCommands = [
  `claude mcp add --transport http wealthtrack ${origin}/mcp --header "Authorization: Bearer $WEALTHTRACK_API_KEY"`,
  `codex mcp add wealthtrack --url ${origin}/mcp --bearer-token-env-var WEALTHTRACK_API_KEY`,
].join('\n')

function accessLabel(key: ApiKeySummary) {
  if (key.access === 'full') return 'Full access'
  if (key.access === 'read') return 'Read only'
  return key.groups.map(group => groupLabels[group]).join(', ')
}

function chosenAccess(): ApiKeyRequest {
  if (keyAccess.value === 'full') return { scope: 'write' }
  if (keyAccess.value === 'read') return { scope: 'read' }
  return { groups: ['read', ...keyGroups.value] }
}

function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Unexpected error'
}

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const [account, list] = await Promise.all([getAccount(), getApiKeys()])
    username.value = account.username
    keys.value = list
  } catch (error) {
    loadError.value = message(error)
  } finally {
    loading.value = false
  }
}

async function submitPassword() {
  passwordChanged.value = false
  passwordError.value = passwordProblem(newPassword.value) ?? null
  if (passwordError.value) return
  if (newPassword.value !== repeatPassword.value) {
    passwordError.value = 'The new passwords do not match.'
    return
  }
  passwordSaving.value = true
  try {
    await changePassword(currentPassword.value, newPassword.value)
    currentPassword.value = ''
    newPassword.value = ''
    repeatPassword.value = ''
    passwordChanged.value = true
  } catch (error) {
    passwordError.value = message(error)
  } finally {
    passwordSaving.value = false
  }
}

function openCreate() {
  keyName.value = ''
  keyAccess.value = 'read'
  keyGroups.value = []
  createError.value = null
  createdKey.value = null
  copied.value = false
  createVisible.value = true
}

async function submitKey() {
  if (!keyName.value.trim()) {
    createError.value = 'Name is required'
    return
  }
  if (keyAccess.value === 'custom' && keyGroups.value.length === 0) {
    createError.value = 'Choose at least one permission, or pick Read only.'
    return
  }
  creating.value = true
  createError.value = null
  try {
    const result = await createApiKey(keyName.value.trim(), chosenAccess())
    createdKey.value = result.key
    keys.value = [...keys.value, result.api_key]
  } catch (error) {
    createError.value = message(error)
  } finally {
    creating.value = false
  }
}

async function copyKey() {
  if (!createdKey.value) return
  await navigator.clipboard.writeText(createdKey.value)
  copied.value = true
}

async function confirmRevoke() {
  const key = revoking.value
  if (!key || revokeBusy.value || !await confirmDanger({
    title: `Revoke “${key.name}”?`,
    message: 'Connected apps that use this key will lose access immediately. You can’t restore the key.',
    action: 'Revoke key',
  }) || revoking.value?.id !== key.id) return
  revokeBusy.value = true
  revokeError.value = null
  try {
    await revokeApiKey(key.id)
    keys.value = keys.value.filter(item => item.id !== key.id)
    revoking.value = null
  } catch (error) {
    revokeError.value = message(error)
  } finally {
    revokeBusy.value = false
  }
}

void load()
</script>

<template>
  <div class="house-settings">
    <div v-if="loadError">
      <Message severity="error" class="w-full">Could not load the account: {{ loadError }}</Message>
      <Button label="Retry" text size="small" class="mt-2" @click="load" />
    </div>

    <section aria-labelledby="password-heading" class="wt-card">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 id="password-heading" class="text-base font-semibold"><Lock />Password</h2>
        <Button size="small" outlined severity="secondary" :disabled="passwordSaving"
          :aria-expanded="editingPassword" :label="editingPassword ? 'Close' : 'Change password'" @click="togglePassword" />
      </div>
      <p class="text-sm text-gray-500 dark:text-zinc-400" :class="{ 'mb-4': editingPassword }">
        <template v-if="username">Signed in as <strong>{{ username }}</strong>.</template>
        <template v-if="editingPassword"> Changing the password signs out your other devices.</template>
      </p>
      <form v-if="editingPassword" class="flex flex-col gap-3" @submit.prevent="submitPassword">
        <input type="text" name="username" autocomplete="username" :value="username" hidden readonly />
        <div>
          <label for="current-password" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Current password</label>
          <InputText id="current-password" v-model="currentPassword" type="password" autocomplete="current-password" class="w-full" required />
        </div>
        <div>
          <label for="new-password" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">New password</label>
          <InputText id="new-password" v-model="newPassword" type="password" autocomplete="new-password" class="w-full" required />
          <p class="text-xs text-gray-500 dark:text-zinc-400 mt-1">At least {{ MIN_PASSWORD_LENGTH }} characters.</p>
        </div>
        <div>
          <label for="repeat-password" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Repeat new password</label>
          <InputText id="repeat-password" v-model="repeatPassword" type="password" autocomplete="new-password" class="w-full" required />
        </div>
        <p v-if="passwordError" role="alert" class="text-xs text-red-600">{{ passwordError }}</p>
        <Message v-if="passwordChanged" severity="success" class="w-full">Password changed. Your other devices are signed out.</Message>
        <div>
          <Button type="submit" label="Save password" size="small" :loading="passwordSaving" />
        </div>
      </form>
    </section>

    <section aria-labelledby="api-keys-heading" class="wt-card">
      <div class="flex flex-wrap items-center gap-3 mb-1">
        <h2 id="api-keys-heading" class="text-base font-semibold"><KeyRound />API keys</h2>
        <Button size="small" outlined severity="secondary" class="ml-auto" :aria-expanded="managingKeys"
          :label="managingKeys ? 'Close' : 'Manage keys'" @click="managingKeys = !managingKeys" />
      </div>
      <p class="text-sm">
        <template v-if="!loading && !loadError">{{ keys.length }} {{ keys.length === 1 ? 'key' : 'keys' }}.</template>
        Grant apps access to your household data.
      </p>
      <template v-if="managingKeys">
        <Button label="Create API key" icon="pi pi-plus" size="small" class="mt-4" @click="openCreate" />
        <details class="text-sm text-gray-500 dark:text-zinc-400 mb-4 max-w-2xl">
          <summary>How keys and permissions work</summary>
          Scripts and automations send a key in the <code>Authorization: Bearer &lt;key&gt;</code> header to call <code>/api/v1</code>.
          Read-only keys can only read. Custom keys can also change the areas you choose, and full-access keys can change everything, including database imports.
          Keys cannot open pages, change the password or manage keys.
        </details>

        <Skeleton v-if="loading" height="6rem" border-radius="8px" />
        <EmptyState v-else-if="!loadError && keys.length === 0" icon="pi pi-key" title="No API keys yet">
          Create a key for each script or automation so you can revoke it on its own.
        </EmptyState>
        <DataTable
          v-else-if="!loadError"
          class="wt-admin-table wt-stack-table"
          :value="keys"
          data-key="id"
          size="small"
          :pt="{ table: { 'aria-label': 'API keys table' } }"
        >
          <Column header="Name" body-class="wt-cell-main">
            <template #body="{ data: row }">
              <p class="wt-admin-name">{{ row.name }}</p>
              <p class="wt-admin-meta">{{ row.prefix }}…</p>
            </template>
          </Column>
          <Column header="Access">
            <template #body="{ data: row }">{{ accessLabel(row) }}</template>
          </Column>
          <Column header="Created">
            <template #body="{ data: row }">{{ formatDateTime(row.created_at) }}</template>
          </Column>
          <Column header="Last used">
            <template #body="{ data: row }">{{ row.last_used_at ? formatDateTime(row.last_used_at) : 'Never' }}</template>
          </Column>
          <Column header="Actions" header-class="wt-col-actions" body-class="wt-cell-actions" style="width: 6rem">
            <template #body="{ data: row }">
              <div class="wt-admin-actions">
                <Button icon="pi pi-trash" text size="small" severity="danger" :aria-label="`Revoke API key ${row.name}`" @click="revoking = row; revokeError = null" />
              </div>
            </template>
          </Column>
        </DataTable>
      </template>
    </section>

    <Dialog
      v-model:visible="createVisible" :closable="!creating" :close-on-escape="!creating" :dismissable-mask="!creating && !createdKey"
      :header="createdKey ? 'Copy your API key' : 'Create API key'"
      :style="{ width: '100%', maxWidth: '36rem' }"
      :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
      modal
      :draggable="false"
    >
      <template v-if="createdKey">
        <Message severity="warn" class="w-full mb-3">Copy this key now. It will not be shown again.</Message>
        <label for="created-key" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">API key</label>
        <div class="flex gap-2 mb-3">
          <input id="created-key" :value="createdKey" readonly class="wt-field w-full font-mono text-xs" @focus="($event.target as HTMLInputElement).select()" />
          <Button :label="copied ? 'Copied' : 'Copy'" :icon="copied ? 'pi pi-check' : 'pi pi-copy'" severity="secondary" size="small" @click="copyKey" />
        </div>
        <p class="text-xs text-gray-500 dark:text-zinc-400 mb-1">Example</p>
        <pre class="wt-field text-xs whitespace-pre-wrap break-all">{{ exampleCommand }}</pre>
        <p class="text-xs text-gray-500 dark:text-zinc-400 mt-3 mb-1">AI agents (MCP), with the key in <code>WEALTHTRACK_API_KEY</code></p>
        <pre class="wt-field text-xs whitespace-pre-wrap break-all" data-testid="mcp-commands">{{ mcpCommands }}</pre>
      </template>
      <form v-else id="create-key-form" class="flex flex-col gap-3" @submit.prevent="submitKey">
        <div>
          <label for="key-name" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Name</label>
          <InputText id="key-name" v-model="keyName" class="w-full" maxlength="64" placeholder="e.g. Home Assistant" autofocus />
        </div>
        <div>
          <label id="key-access-label" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Access</label>
          <Select v-model="keyAccess" :options="accessOptions" option-label="label" option-value="value" class="w-full" aria-labelledby="key-access-label" />
        </div>
        <fieldset v-if="keyAccess === 'custom'" class="flex flex-col gap-2">
          <legend class="text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">Can also change</legend>
          <p class="text-xs text-gray-500 dark:text-zinc-400">Every key can read everything. Database imports need full access.</p>
          <div v-for="group in groupOptions" :key="group.value" class="flex items-start gap-2">
            <Checkbox v-model="keyGroups" :value="group.value" :input-id="`key-group-${group.value}`" class="mt-0.5" />
            <div>
              <label :for="`key-group-${group.value}`" class="text-sm text-gray-700 dark:text-zinc-300">{{ groupLabels[group.value] }}</label>
              <p class="text-xs text-gray-500 dark:text-zinc-400">{{ group.description }}</p>
            </div>
          </div>
        </fieldset>
        <p v-if="createError" role="alert" class="text-xs text-red-600">{{ createError }}</p>
      </form>
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <Button v-if="createdKey" label="Done" @click="createVisible = false" />
          <template v-else>
            <Button label="Cancel" severity="secondary" outlined @click="createVisible = false" />
            <Button type="submit" form="create-key-form" label="Create key" :loading="creating" />
          </template>
        </div>
      </template>
    </Dialog>

    <Dialog
      :visible="!!revoking" :closable="!revokeBusy" :close-on-escape="!revokeBusy" :dismissable-mask="!revokeBusy"
      :header="revoking ? `Revoke &quot;${revoking.name}&quot;?` : ''"
      :style="{ width: 'calc(100vw - 2rem)', maxWidth: '32rem' }"
      modal
      @update:visible="(v) => !v && (revoking = null)"
    >
      <p class="text-sm text-gray-700 dark:text-zinc-300">Anything still using <strong>{{ revoking?.name }}</strong> will get 401 responses. This cannot be undone.</p>
      <p v-if="revokeError" role="alert" class="text-xs text-red-600 mt-2">{{ revokeError }}</p>
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <Button label="Cancel" severity="secondary" outlined size="small" @click="revoking = null" />
          <Button label="Revoke" severity="danger" size="small" :loading="revokeBusy" @click="confirmRevoke" />
        </div>
      </template>
    </Dialog>
  </div>
</template>
