<script setup lang="ts">
import Glyph from '../../design/Glyph.vue'
import type { Look } from '../../design/itemLook'

defineProps<{ name: string; look: Look; amount?: string }>()
</script>

<template>
  <span class="item-option">
    <Glyph :name="look.name ?? ''" :icon="look.icon" :type="look.type" :color="look.color" :item-color="look.itemColor" />
    <span>{{ name }}</span>
    <span v-if="amount" class="item-amount">{{ amount }}</span>
  </span>
</template>

<style scoped>
.item-option { display: flex; align-items: center; gap: .7rem; flex: 1; min-width: 0; }
.item-option > span:nth-child(2) { flex: 1; min-width: 0; }
.item-amount { flex: none; color: var(--wt-text-muted); font-size: .92rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.house-glyph { width: 1.9rem; height: 1.9rem; }
.house-glyph :deep(svg) { width: 1.05rem; height: 1.05rem; }
</style>
