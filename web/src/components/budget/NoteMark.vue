<script setup lang="ts">
import { MessageSquareText } from '@lucide/vue'

defineProps<{ note?: string }>()
</script>

<template>
  <span v-if="note" class="note-mark" :title="note">
    <MessageSquareText aria-hidden="true" />
    <span class="sr-only">{{ $t('note') }}</span>
  </span>
</template>

<style scoped>
.note-mark svg { display: inline; width: 1.1em; height: 1.1em; margin-right: .25em; vertical-align: -.2em; color: var(--wt-text); }
</style>
