<script setup lang="ts">
import type { Category } from '../../types'
import { sectionOfType } from '../admin/householdCategories'
import Glyph from '../../design/Glyph.vue'

defineProps<{ name: string; category?: Pick<Category, 'type' | 'icon' | 'color'> }>()
</script>

<template>
  <span class="category-option">
    <Glyph :name="category ? name : ''" :icon="category?.icon" :color="category?.color ?? 'var(--wt-text-muted)'" :type="category && sectionOfType(category.type)" />
    <span>{{ name }}</span>
  </span>
</template>

<style scoped>
.category-option { display: flex; align-items: center; gap: .7rem; min-width: 0; }
.house-glyph { width: 1.9rem; height: 1.9rem; }
.house-glyph :deep(svg) { width: 1.05rem; height: 1.05rem; }
</style>
