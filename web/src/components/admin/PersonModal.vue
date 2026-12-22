<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed } from 'vue'
import type { Person, CreatePersonPayload, UpdatePersonPayload } from '../../types/index'
import { getPerson } from '../../api/client'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { Trash2 } from '@lucide/vue'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Button from 'primevue/button'

function toSlug(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

const props = defineProps<{
  mode: 'create' | 'edit'
  item?: Person
  existingIds?: string[]
  saving: boolean
  saveError: string | null
  onSave: (payload: CreatePersonPayload | UpdatePersonPayload) => void
  onCancel: () => void
}>()

const confirmDanger = useDangerConfirm()
type Account = NonNullable<Person['accounts']>[number]
const accounts = ref<Account[]>([])
const saved = new WeakSet<Account>()
const loading = ref(props.mode === 'edit')
const loadFailed = ref(false)
const name = ref(props.mode === 'edit' ? props.item!.name : '')
const validationError = ref<string | null>(null)

async function loadDetails() {
  try {
    const person = await getPerson(props.item!.id)
    accounts.value = person.accounts ?? []
    accounts.value.forEach(account => saved.add(account))
  } catch {
    loadFailed.value = true
    validationError.value = tr('couldNotLoadAccountDetailsReopenThisPerson')
  } finally {
    loading.value = false
  }
}
if (loading.value) void loadDetails()

async function removeAccount(account: Account) {
  if (saved.has(account) && !await confirmDanger({
    title: tr('removeAccountReference'),
    message: tr('savingThisPersonWillRemoveTheSelectedAccount'),
    action: tr('removeAccount'),
  })) return
  accounts.value = accounts.value.filter(item => item !== account)
}

const slugPreview = computed(() => props.mode === 'create' ? toSlug(name.value) : props.item!.id)
const slugConflict = computed(() => {
  if (props.mode !== 'create') return false
  const slug = slugPreview.value
  if (!slug) return false
  return (props.existingIds ?? []).includes(slug)
})

function handleSubmit() {
  if (loading.value || loadFailed.value || props.saving) return
  if (accounts.value.some(a => !a.number.trim())) {
    validationError.value = tr('enterAnAccountNumberOrRemoveTheEmpty')
    return
  }
  if (!name.value.trim()) {
    validationError.value = tr('nameIsRequired')
    return
  }
  if (slugConflict.value) {
    validationError.value = tr('duplicatePersonId', { id: slugPreview.value })
    return
  }
  validationError.value = null
  const values = accounts.value.map(({ kind, institution, number }) => ({
    kind, number: number.trim(), institution: institution?.trim() || undefined,
  }))
  props.onSave({ name: name.value.trim(), accounts: props.mode === 'edit' || values.length ? values : undefined })
}
</script>

<template>
  <Dialog
    :header="mode === 'create' ? $t('addPerson') : $t('editPerson')"
    :visible="true"
    @update:visible="(v) => !v && onCancel()"
    :style="{ width: '100%', maxWidth: '32rem' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    modal
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
  >
    <div class="mb-3">
      <label for="person-name" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('name') }}</label>
      <InputText id="person-name" maxlength="240" v-model="name" class="w-full" autofocus @keydown.enter.prevent="!saving && !slugConflict && handleSubmit()" />
    </div>
    <div v-if="slugConflict" class="mb-3">
      <label for="person-slug" class="block text-xs font-medium text-gray-500 dark:text-zinc-400 mb-1">{{ $t('idSlugReadOnly') }}</label>
      <input
        id="person-slug"
        type="text"
        :value="slugPreview"
        readonly
        class="wt-field w-full cursor-not-allowed"
      />
      <p v-if="slugConflict" class="text-xs text-red-600 mt-1">{{ $t('aPersonWithId') }}{{ slugPreview }}{{ $t('alreadyExists') }}</p>
    </div>
    <section v-if="!loading && !loadFailed" class="grid gap-3 mb-3">
      <h3 class="font-medium">{{ $t('accountDetailsOptional') }}</h3>
      <fieldset v-for="(account, i) in accounts" :key="i" class="grid gap-2">
        <div class="flex gap-2">
          <span class="wt-native-select flex-1">
            <select class="wt-field" v-model="account.kind" :aria-label="$t('accountType')">
              <option value="iban">IBAN</option>
              <option value="trading">{{ $t('tradingAccount') }}</option>
              <option value="depot">{{ $t('depotNumber') }}</option>
            </select>
          </span>
          <Button text severity="danger" :aria-label="$t('removeAccount')" @click="removeAccount(account)"><Trash2 :size="16" /></Button>
        </div>
        <InputText v-model="account.institution" :placeholder="$t('bankOrBrokerOptional')" :aria-label="$t('bankOrBroker')" maxlength="240" />
        <InputText v-model="account.number" :placeholder="account.kind === 'iban' ? 'IBAN' : $t('accountNumber')"
          :aria-label="$t('accountNumber')" autocomplete="off" :spellcheck="false" maxlength="80" />
      </fieldset>
      <Button outlined severity="secondary" :label="$t('addAccount')" v-if="accounts.length < 50" @click="accounts.push({ kind: 'iban', number: '' })" />
    </section>
    <p v-if="validationError" class="text-xs text-red-600 mt-2">{{ validationError }}</p>
    <p v-if="saveError" class="text-xs text-red-600 mt-2">{{ saveError }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="$t('cancel')" severity="secondary" outlined @click="onCancel" type="button" />
        <Button :label="saving ? $t('saving') : $t('save')" :disabled="saving || slugConflict || loading || loadFailed" @click="handleSubmit" type="button" />
      </div>
    </template>
  </Dialog>
</template>
