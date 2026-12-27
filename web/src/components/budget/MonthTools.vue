<script setup lang="ts">
import { Copy, Trash2 } from '@lucide/vue'
import Button from 'primevue/button'
import { onPhone } from '../../design/size'

defineProps<{ clearable: boolean }>()
defineEmits<{ copy: [opener: HTMLElement]; clear: [] }>()
</script>

<template>
  <div class="month-tools">
    <Button severity="secondary" :outlined="!onPhone" :text="onPhone" :title="$t('copyFromAnotherMonth')" @click="$emit('copy', $event.currentTarget as HTMLElement)">
      <Copy aria-hidden="true" /><span>{{ $t('copyFromAnotherMonth') }}</span>
    </Button>
    <Button severity="secondary" :outlined="!onPhone" :text="onPhone" :title="$t('clearMonth')" :disabled="!clearable" @click="$emit('clear')">
      <Trash2 aria-hidden="true" /><span>{{ $t('clearMonth') }}</span>
    </Button>
  </div>
</template>

<style scoped>
.month-tools { display: flex; align-items: center; gap: .4rem; }
@media (max-width: 1170px) {
  .month-tools > button { width: 2.75rem; padding: 0; justify-content: center; }
  .month-tools span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
@media (max-width: 767px) {
  .month-tools { gap: 0; }
  .month-tools > button { height: 2.75rem; color: var(--wt-text-muted); }
}
@media (max-width: 380px) {
  .month-tools > button { width: 1.85rem; }
}
</style>
