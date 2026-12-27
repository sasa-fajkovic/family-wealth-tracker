<script setup lang="ts">
import { tr, translateApiError } from '../../i18n'
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../../../../server/src/shared/password'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useUnsavedChoice } from '../../composables/useUnsavedChoice'
import { computed, ref } from 'vue'
import { KeyRound, Lock } from '@lucide/vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import { ApiError, changePassword, createApiKey, getAccount, getApiKeys, getConnections, revokeApiKey, type ApiKeyRequest } from '../../api/client'
import type { ApiKeyAccess, ApiKeyGroup, ApiKeySummary, AppConnection } from '../../../../contracts/account'
import { formatDateTime } from '../../utils/format'
import { hasKeyboard } from '../../utils/keyboard'
import EmptyState from '../ui/EmptyState.vue'
import UnsavedDialog from '../ui/UnsavedDialog.vue'
import ConnectedApps from './ConnectedApps.vue'

const confirmDanger = useDangerConfirm()
const accessOptions: { label: string; value: ApiKeyAccess }[] = [
  { label: tr('readOnly'), value: 'read' },
  { label: tr('fullAccess'), value: 'full' },
  { label: tr('custom'), value: 'custom' },
]
const groupLabels: Record<ApiKeyGroup, string> = {
  read: tr('read'),
  balances: tr('balances'),
  setup: tr('setup'),
  budget: tr('budget'),
  review: tr('review'),
}
const groupOptions: { value: ApiKeyGroup; description: string }[] = [
  { value: 'balances', description: tr('recordCorrectAndDeleteMonthlyBalances') },
  { value: 'setup', description: tr('addChangeAndDeletePeopleCategoriesAndAssets') },
  { value: 'budget', description: tr('editTheBudgetPlan') },
  { value: 'review', description: tr('editTheMonthReviewAndImportBankStatements') },
]

const username = ref('')
const mcpAddress = ref<string | null>(null)
const connections = ref<AppConnection[]>([])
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

const { asking, choose, leaveField } = useUnsavedChoice()
const passwordForm = ref<HTMLFormElement>()
const passwordTyped = () => !!(currentPassword.value || newPassword.value || repeatPassword.value)
async function leavePassword(event: KeyboardEvent) {
  await leaveField(event.target as HTMLElement, {
    left: passwordTyped,
    save: () => passwordForm.value?.requestSubmit(),
    discard: togglePassword,
  })
  if (editingPassword.value && !passwordTyped()) togglePassword()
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
  if (key.access === 'full') return tr('fullAccess')
  if (key.access === 'read') return tr('readOnly')
  return key.groups.map(group => groupLabels[group]).join(', ')
}

function chosenAccess(): ApiKeyRequest {
  if (keyAccess.value === 'full') return { scope: 'write' }
  if (keyAccess.value === 'read') return { scope: 'read' }
  return { groups: ['read', ...keyGroups.value] }
}

function message(error: unknown) {
  return error instanceof ApiError ? error.message : tr('unexpectedError')
}

async function load() {
  loading.value = true
  loadError.value = null
  try {
    await Promise.all([
      getAccount().show(account => {
        username.value = account.username
        mcpAddress.value = account.mcp_address
      }),
      getConnections().show(list => { connections.value = list }),
      getApiKeys().show(list => {
        keys.value = list
        loading.value = false
      }),
    ])
  } catch (error) {
    loadError.value = message(error)
  } finally {
    loading.value = false
  }
}

async function submitPassword() {
  passwordChanged.value = false
  const problem = passwordProblem(newPassword.value)
  passwordError.value = problem ? translateApiError(problem) : null
  if (passwordError.value) return
  if (newPassword.value !== repeatPassword.value) {
    passwordError.value = tr('theNewPasswordsDoNotMatch')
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
    createError.value = tr('nameIsRequired')
    return
  }
  if (keyAccess.value === 'custom' && keyGroups.value.length === 0) {
    createError.value = tr('chooseAtLeastOnePermissionOrPickRead')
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
    title: tr('revokeNamed', { name: key.name }),
    message: tr('connectedAppsThatUseThisKeyWillLose'),
    action: tr('revokeKey'),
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
    <UnsavedDialog :visible="asking" @choose="choose" />
    <div v-if="loadError">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadTheAccount') }} {{ loadError }}</Message>
      <Button :label="$t('retry')" text size="small" class="mt-2" @click="load" />
    </div>

    <section aria-labelledby="password-heading" class="wt-card">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 id="password-heading" class="text-base font-semibold"><Lock />{{ $t('password') }}</h2>
        <Button size="small" outlined severity="secondary" :disabled="passwordSaving"
          :aria-expanded="editingPassword" :label="editingPassword ? $t('close') : $t('changePassword')" @click="togglePassword" />
      </div>
      <p class="text-sm text-gray-500 dark:text-zinc-400" :class="{ 'mb-4': editingPassword }">
        <template v-if="username">{{ $t('signedInAs') }} <strong>{{ username }}</strong>.</template>
        <template v-if="editingPassword"> {{ $t('changingThePasswordSignsOutYourOtherDevices') }}</template>
      </p>
      <form v-if="editingPassword" ref="passwordForm" class="flex flex-col gap-3" @submit.prevent="submitPassword">
        <input type="text" name="username" autocomplete="username" :value="username" hidden readonly />
        <div>
          <label for="current-password" class="mb-1 block">{{ $t('currentPassword') }}</label>
          <InputText id="current-password" v-model="currentPassword" @keydown.esc="currentPassword = ''; leavePassword($event)" type="password" autocomplete="current-password" class="w-full" required />
        </div>
        <div>
          <label for="new-password" class="mb-1 block">{{ $t('newPassword') }}</label>
          <InputText id="new-password" v-model="newPassword" @keydown.esc="newPassword = ''; leavePassword($event)" type="password" autocomplete="new-password" class="w-full" required />
          <p class="text-xs text-gray-500 dark:text-zinc-400 mt-1">{{ $t('atLeast') }} {{ MIN_PASSWORD_LENGTH }} {{ $t('characters') }}</p>
        </div>
        <div>
          <label for="repeat-password" class="mb-1 block">{{ $t('repeatNewPassword') }}</label>
          <InputText id="repeat-password" v-model="repeatPassword" @keydown.esc="repeatPassword = ''; leavePassword($event)" type="password" autocomplete="new-password" class="w-full" required />
        </div>
        <p v-if="passwordError" role="alert" class="text-xs text-red-600">{{ passwordError }}</p>
        <Message v-if="passwordChanged" severity="success" class="w-full">{{ $t('passwordChangedYourOtherDevicesAreSignedOut') }}</Message>
        <div>
          <Button type="submit" :label="$t('savePassword')" size="small" :loading="passwordSaving" />
        </div>
      </form>
    </section>

    <ConnectedApps v-model="connections" :address="mcpAddress" :ready="!!username" />

    <section aria-labelledby="api-keys-heading" class="wt-card">
      <div class="flex flex-wrap items-center gap-3 mb-1">
        <h2 id="api-keys-heading" class="text-base font-semibold"><KeyRound />{{ $t('apiKeys') }}</h2>
        <Button size="small" outlined severity="secondary" class="ml-auto" :aria-expanded="managingKeys"
          :label="managingKeys ? $t('close') : $t('manageKeys')" @click="managingKeys = !managingKeys" />
      </div>
      <p class="text-sm">
        <template v-if="!loading && !loadError">{{ $t('keysCount', keys.length) }}.</template>
        {{ $t('forScriptsAndAppsThatCannotSignIn') }}
      </p>
      <template v-if="managingKeys">
        <Button :label="$t('createAPIKey')" icon="pi pi-plus" size="small" outlined severity="secondary" class="mt-4" @click="openCreate" />
        <details class="text-sm text-gray-500 dark:text-zinc-400 mb-4 max-w-2xl">
          <summary>{{ $t('howKeysAndPermissionsWork') }}</summary>
          {{ $t('scriptsAndAutomationsSendAKeyInThe') }} <code>Authorization: Bearer &lt;key&gt;</code> {{ $t('headerToCall') }} <code>/api/v1</code>.
          {{ $t('readOnlyKeysCanOnlyRead') }}
        </details>

        <Skeleton v-if="loading" height="6rem" border-radius="8px" />
        <EmptyState v-else-if="!loadError && keys.length === 0" icon="pi pi-key" :title="$t('noAPIKeysYet')">
          {{ $t('createAKeyForEachScriptOrAutomation') }}
        </EmptyState>
        <div v-else-if="!loadError" class="wt-admin-table">
          <table :aria-label="$t('apiKeysTable')">
            <thead>
              <tr>
                <th>{{ $t('name') }}</th>
                <th>{{ $t('access') }}</th>
                <th>{{ $t('created') }}</th>
                <th>{{ $t('lastUsed') }}</th>
                <th><span class="sr-only">{{ $t('actions') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in keys" :key="row.id">
                <td class="wt-cell-main">
                  <p class="wt-admin-name">{{ row.name }}</p>
                  <p class="wt-admin-meta">{{ row.prefix }}…</p>
                </td>
                <td>{{ accessLabel(row) }}</td>
                <td :data-label="$t('created')">{{ formatDateTime(row.created_at) }}</td>
                <td :data-label="$t('lastUsed')">{{ row.last_used_at ? formatDateTime(row.last_used_at) : $t('never') }}</td>
                <td class="wt-cell-actions">
                  <div class="wt-admin-actions">
                    <Button icon="pi pi-trash" text size="small" severity="danger" :aria-label="tr('revokeKeyNamed', { name: row.name })" @click="revoking = row; revokeError = null" />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <Dialog
      v-model:visible="createVisible" :closable="!creating" :close-on-escape="!creating" :dismissable-mask="!creating && !createdKey && !keyName"
      :header="createdKey ? $t('copyYourAPIKey') : $t('createAPIKey')"
      :style="{ width: '100%', maxWidth: '36rem' }"
      :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
      modal
      :draggable="false"
    >
      <template v-if="createdKey">
        <Message severity="warn" class="w-full mb-3">{{ $t('copyThisKeyNowItWillNotBe') }}</Message>
        <label for="created-key" class="mb-1 block">{{ $t('apiKey') }}</label>
        <div class="flex gap-2 mb-3">
          <input id="created-key" :value="createdKey" readonly class="wt-field w-full font-mono text-xs" @focus="($event.target as HTMLInputElement).select()" />
          <Button :label="copied ? $t('copied') : $t('copy')" :icon="copied ? 'pi pi-check' : 'pi pi-copy'" severity="secondary" size="small" @click="copyKey" />
        </div>
        <p class="text-xs text-gray-500 dark:text-zinc-400 mb-1">{{ $t('example') }}</p>
        <pre class="wt-field text-xs whitespace-pre-wrap break-all">{{ exampleCommand }}</pre>
        <p class="text-xs text-gray-500 dark:text-zinc-400 mt-3 mb-1">{{ $t('aiAgentsMCPWithTheKeyIn') }} <code>WEALTHTRACK_API_KEY</code></p>
        <pre class="wt-field text-xs whitespace-pre-wrap break-all" data-testid="mcp-commands">{{ mcpCommands }}</pre>
      </template>
      <form v-else id="create-key-form" class="flex flex-col gap-3" @submit.prevent="submitKey">
        <div>
          <label for="key-name" class="mb-1 block">{{ $t('name') }}</label>
          <InputText id="key-name" v-model="keyName" class="w-full" maxlength="64" :placeholder="$t('eGHomeAssistant')" :autofocus="hasKeyboard()" />
        </div>
        <div>
          <label id="key-access-label" class="mb-1 block">{{ $t('access') }}</label>
          <Select v-model="keyAccess" :options="accessOptions" option-label="label" option-value="value" class="w-full" aria-labelledby="key-access-label" />
        </div>
        <fieldset v-if="keyAccess === 'custom'" class="flex flex-col gap-2">
          <legend class="mb-1">{{ $t('canAlsoChange') }}</legend>
          <p class="text-xs text-gray-500 dark:text-zinc-400">{{ $t('everyKeyCanReadEverythingDatabaseImportsNeed') }}</p>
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
          <Button v-if="createdKey" :label="$t('done')" @click="createVisible = false" />
          <template v-else>
            <Button :label="$t('cancel')" severity="secondary" outlined @click="createVisible = false" />
            <Button type="submit" form="create-key-form" :label="$t('createKey')" :loading="creating" />
          </template>
        </div>
      </template>
    </Dialog>

    <Dialog
      :visible="!!revoking" :closable="!revokeBusy" :close-on-escape="!revokeBusy" :dismissable-mask="!revokeBusy"
      :header="revoking ? tr('revokeKeyConfirm', { name: revoking.name }) : ''"
      :style="{ width: 'calc(100vw - 2rem)', maxWidth: '32rem' }"
      modal
      @update:visible="(v) => !v && (revoking = null)"
    >
      <p class="text-sm text-gray-700 dark:text-zinc-300">{{ $t('anythingStillUsing') }} <strong>{{ revoking?.name }}</strong> {{ $t('willGet401ResponsesThisCannotBeUndone') }}</p>
      <p v-if="revokeError" role="alert" class="text-xs text-red-600 mt-2">{{ revokeError }}</p>
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <Button :label="$t('cancel')" severity="secondary" outlined size="small" @click="revoking = null" />
          <Button :label="$t('revoke')" severity="danger" size="small" :loading="revokeBusy" @click="confirmRevoke" />
        </div>
      </template>
    </Dialog>
  </div>
</template>
