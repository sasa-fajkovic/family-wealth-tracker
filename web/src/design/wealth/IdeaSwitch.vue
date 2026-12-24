<script setup lang="ts">
import { ideas, useIdea } from './ideas'

const idea = useIdea()
</script>

<template>
  <div class="idea-switch" role="group" :aria-label="$t('design')">
    <span aria-hidden="true">{{ $t('design') }}</span>
    <button v-for="one in ideas" :key="one.id" type="button" :aria-pressed="idea === one.id" :aria-label="one.id ? $t('design') + ' ' + one.label + ', ' + one.name : one.name" :title="one.name" @click="idea = one.id">{{ one.label }}</button>
  </div>
</template>

<style scoped>
.idea-switch { display: flex; align-items: center; width: fit-content; padding: 3px; border: 1px dashed var(--wt-accent); border-radius: calc(var(--wt-radius) + 3px); font-size: .84rem; font-weight: 600; color: var(--wt-text-muted); }
span { padding-inline: .55rem .3rem; }
button { min-width: 2.15rem; min-height: 2.15rem; padding-inline: .5rem; border-radius: var(--wt-radius); }
button:hover { color: var(--wt-text); background: var(--wt-hover); }
button[aria-pressed=true] { background: var(--wt-action); color: var(--wt-on-action); }
@media (max-width: 767px) {
  span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  button { min-width: 2.5rem; min-height: 2.5rem; }
}
@media (max-width: 359px) {
  button { min-width: 1.85rem; padding-inline: .2rem; }
}
</style>
