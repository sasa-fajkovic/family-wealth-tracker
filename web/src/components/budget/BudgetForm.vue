<script setup lang="ts">
import { nextTick, provide, ref, useId } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { lastSaved, refreshBudget, type Saved } from '../../composables/useBudgetMonth'
import { tr } from '../../i18n'
import { hasKeyboard } from '../../utils/keyboard'

type Task = () => Promise<Saved | false | void>
const props = defineProps<{ title: string; action?: string; ready?: boolean; save: Task; remove?: Task; removeLabel?: string }>()
const emit = defineEmits<{ close: [] }>()
const id = useId()
const saving = ref(false)
const changed = ref(false)
const error = ref('')
provide('choicesLocked', saving)
provide('choiceMade', () => { changed.value = true })

async function focusChoice() {
  await nextTick()
  const form = document.getElementById(id)
  if (hasKeyboard() && !props.ready && !form?.querySelector('[autofocus]')) form?.querySelector<HTMLElement>('[role=combobox]')?.focus()
}
function escape(event: KeyboardEvent) {
  const field = event.target as HTMLElement
  if (saving.value || event.isComposing || field.role !== 'combobox' || field.ariaExpanded === 'true') return
  event.stopPropagation()
  emit('close')
}
async function run(task?: Task) {
  if (saving.value || !task) return
  const focused = document.activeElement as HTMLElement | null
  saving.value = true
  error.value = ''
  try {
    const result = await task()
    if (result !== false) {
      await refreshBudget()
      emit('close')
      lastSaved.value = result ?? {}
      return
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  } finally {
    saving.value = false
  }
  await nextTick()
  focused?.focus()
  if (error.value) document.getElementById(id)?.querySelector(':scope > [role=alert]')?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <Dialog visible modal :header="title" :draggable="false" :dismissable-mask="!saving && !changed" :closable="!saving" :close-on-escape="!saving"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }" :style="{ width: '30rem', maxWidth: '95vw', maxHeight: '96%' }"
    @show="focusChoice" @update:visible="emit('close')">
    <form :id="id" class="wt-fields budget-form" @input="changed = true" @keydown.esc.capture="escape" @submit.prevent="run(props.save)">
      <fieldset :disabled="saving"><slot /></fieldset>
      <p v-if="error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button v-if="remove" class="form-remove" type="button" severity="danger" text :label="removeLabel ?? $t('remove')" :disabled="saving" @click="run(props.remove)" />
      <Button type="button" :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="emit('close')" />
      <Button type="submit" :form="id" :label="action ?? $t('save')" :loading="saving" :autofocus="ready" />
    </template>
  </Dialog>
</template>
