<script setup lang="ts">
import { computed, ref } from 'vue'
import ColorPicker from 'primevue/colorpicker'
import { tr } from '../../i18n'
import { swatches } from '../../utils/palette'

const model = defineModel<string>()
const picked = computed(() => model.value?.toLowerCase())
const custom = computed(() => !!picked.value && !swatches.some(({ value }) => value === picked.value))
const label = computed(() => tr('customColor') + (custom.value ? ' ' + picked.value : ''))
const mixing = ref(false)
const dismissing = ref(false)
const hex = computed({
  get: () => (picked.value ?? swatches[0].value).slice(1),
  set: value => { model.value = '#' + value },
})
</script>

<template>
  <div class="color-swatches">
    <button v-for="swatch in swatches" :key="swatch.value" type="button" :aria-label="swatch.label" :title="swatch.label"
      :aria-pressed="picked === swatch.value" :style="{ background: swatch.value }" @click="model = swatch.value" />
    <ColorPicker v-model="hex" format="hex" class="mixer" :class="{ chosen: custom }"
      :pt="{ preview: { 'aria-label': label, title: label } }"
      @show="mixing = true" @hide="mixing = false" @keydown.capture="dismissing = mixing" @keydown.esc="dismissing && $event.stopPropagation()" />
  </div>
</template>

<style scoped>
.color-swatches { --swatch: 1.75rem; display: grid; grid-template-columns: repeat(9, minmax(0, var(--swatch))); gap: .45rem; }
.color-swatches button, .mixer :deep(input) { display: block; width: 100%; height: auto; min-height: 0; aspect-ratio: 1; border-radius: 50%; }
.color-swatches button:is(:hover, [aria-pressed=true]), .mixer.chosen :deep(input) { outline: 2px solid var(--wt-text); outline-offset: 1px; }
.mixer { display: block; }
.mixer:not(.chosen) :deep(input) { background-image: conic-gradient(#ef4444, #fbbf24, #84cc16, #0ea5e9, #6366f1, #ec4899, #ef4444); }
@media (pointer: coarse) { .color-swatches { --swatch: 2rem; } }
</style>
