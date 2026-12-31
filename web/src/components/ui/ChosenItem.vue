<script setup lang="ts">
import Glyph from '../../design/Glyph.vue'
import type { Look } from '../../design/itemLook'

defineProps<{ name: string; look: Look }>()
</script>

<template>
  <span class="chosen-item"><Glyph :name="look.name ?? ''" :icon="look.icon" :type="look.type" :color="look.color" :item-color="look.itemColor" />{{ name }}</span>
</template>

<style scoped>
.chosen-item { display: flex; align-items: center; gap: .6rem; min-width: 0; }
.house-glyph { width: 1.65rem; height: 1.65rem; margin-block: -.1rem; }
.house-glyph :deep(svg) { width: .95rem; height: .95rem; }
</style>
