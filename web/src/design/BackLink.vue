<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import { ArrowLeft } from '@lucide/vue'

defineProps<{ to: RouteLocationRaw; label: string }>()
</script>

<template>
  <RouterLink class="back" :to="to"><ArrowLeft aria-hidden="true" />{{ label }}</RouterLink>
</template>

<style scoped>
.back { display: flex; align-items: center; gap: .45rem; width: fit-content; min-height: 2.2rem; font-size: var(--step-size); font-weight: 570; color: var(--wt-accent); }
.back:hover { text-decoration: underline; text-underline-offset: .22em; }
</style>
