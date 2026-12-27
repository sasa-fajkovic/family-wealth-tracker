<script setup lang="ts">
import { tr } from '../../i18n'
import { ref, computed } from 'vue'
import { toSlug } from '../../../../server/src/shared/slug'
import { hasKeyboard } from '../../utils/keyboard'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Button from 'primevue/button'

const props = defineProps<{ existingIds: string[]; saving: boolean; saveError: string | null }>()
const emit = defineEmits<{ save: [name: string]; close: [] }>()

const name = ref('')
const validationError = ref<string | null>(null)
const slug = computed(() => toSlug(name.value))
const slugConflict = computed(() => !!slug.value && props.existingIds.includes(slug.value))

function submit() {
  if (props.saving || slugConflict.value) return
  validationError.value = name.value.trim() ? null : tr('nameIsRequired')
  if (!validationError.value) emit('save', name.value.trim())
}
</script>

<template>
  <Dialog
    :header="$t('addPerson')"
    :visible="true"
    @update:visible="open => !open && emit('close')"
    :style="{ width: '100%', maxWidth: '32rem' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    modal
    :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
  >
    <div v-return-focus class="mb-3">
      <label for="person-name" class="mb-1 block">{{ $t('name') }}</label>
      <InputText id="person-name" maxlength="240" v-model="name" class="w-full" :autofocus="hasKeyboard()" @keydown.enter.prevent="submit" />
    </div>
    <div v-if="slugConflict" class="mb-3">
      <label for="person-slug" class="mb-1 block">{{ $t('idSlugReadOnly') }}</label>
      <input id="person-slug" type="text" :value="slug" readonly class="wt-field w-full cursor-not-allowed" />
      <p role="alert" class="text-xs text-red-600 mt-1">{{ $t('aPersonWithId') }}{{ slug }}{{ $t('alreadyExists') }}</p>
    </div>
    <p v-if="validationError" role="alert" class="text-xs text-red-600 mt-2">{{ validationError }}</p>
    <p v-if="saveError" role="alert" class="text-xs text-red-600 mt-2">{{ saveError }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button :label="$t('cancel')" severity="secondary" outlined @click="emit('close')" type="button" />
        <Button :label="saving ? $t('saving') : $t('save')" :disabled="saving || slugConflict" @click="submit" type="button" />
      </div>
    </template>
  </Dialog>
</template>
