<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import type { UnsavedChoice } from '../../composables/useUnsavedChoice'

defineProps<{ visible: boolean; blocked?: string }>()
defineEmits<{ choose: [choice: UnsavedChoice] }>()
</script>

<template>
  <Dialog :visible="visible" modal :header="$t('unsavedChangesLabel')" :closable="false" :draggable="false" :style="{ width: 'calc(100vw - 2rem)', maxWidth: '26rem' }" @keydown.esc.stop="$emit('choose', 'stay')">
    <p>{{ blocked || $t('saveYourChanges') }}</p>
    <template #footer>
      <Button :label="$t('stay')" autofocus severity="secondary" outlined @click="$emit('choose', 'stay')" />
      <Button :label="$t('discard')" severity="danger" text @click="$emit('choose', 'discard')" />
      <Button :label="$t('save')" :disabled="!!blocked" @click="$emit('choose', 'save')" />
    </template>
  </Dialog>
</template>
