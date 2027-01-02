<script setup lang="ts">
import HelpMark from './HelpMark.vue'

defineProps<{ text: string; about: string }>()
</script>

<template>
  <div class="help-field">
    <slot />
    <HelpMark :text="text" :about="about" />
  </div>
</template>

<style>
.help-field { position: relative; display: grid; grid-template-columns: auto minmax(0,1fr); align-items: center; gap: .35rem; min-width: 0; }
.budget-form .help-field > :is(label, .wt-choice) { display: contents; }
.help-field > :not(.help-mark) > * { grid-column: 1/-1; }
.help-field > :is(.wt-choice, .note-field) > span:first-child { grid-column: 1; }
.help-field > .help-mark { grid-area: 1/2; }
.help-field:has(> .form-check) { display: flex; align-items: flex-start; }
.budget-form .help-field > .form-check { display: flex; }
</style>
