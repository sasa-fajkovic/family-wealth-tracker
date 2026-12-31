<script setup lang="ts">
import { categoryLook, plainLooks } from '../../design/itemLook'
import type { Category } from '../../types'
import ItemOption from './ItemOption.vue'

defineProps<{ name: string; category?: Pick<Category, 'name' | 'type' | 'icon' | 'color'> }>()
</script>

<template>
  <ItemOption :name="name" :look="category ? categoryLook(category) : plainLooks.none" />
</template>
