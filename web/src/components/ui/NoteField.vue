<script setup lang="ts">
defineProps<{ label: string; autofocus?: boolean }>()
const model = defineModel<string>({ required: true })

function submit(event: KeyboardEvent) {
  (event.target as HTMLTextAreaElement).form?.requestSubmit()
}
</script>

<template>
  <label class="note-field">
    <span>{{ label }}</span>
    <span class="note-space" :data-text="model + ' '">
      <textarea v-model="model" class="wt-field" rows="3" autocomplete="off" :autofocus="autofocus" @keydown.ctrl.enter.prevent="submit" @keydown.meta.enter.prevent="submit"></textarea>
    </span>
  </label>
</template>

<style scoped>
.note-field { display: grid; gap: .35rem; min-width: 0; }
.note-space { display: grid; min-width: 0; }
.note-space::after, .note-space textarea { grid-area: 1/1; min-width: 0; font-size: 1rem; font-weight: 400; line-height: 1.5rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.note-space::after { content: attr(data-text); visibility: hidden; padding: .5rem .75rem; border: 1px solid transparent; }
.note-space textarea { width: 100%; height: 100%; resize: none; overflow: hidden; }
</style>
