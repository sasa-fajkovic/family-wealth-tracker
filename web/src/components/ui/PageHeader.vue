<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <header class="wt-page-header">
    <div class="wt-page-heading">
      <h1 class="wt-page-title">{{ title }}</h1>
      <p v-if="description" class="wt-page-description">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="wt-page-actions">
      <slot name="actions" />
    </div>
  </header>
</template>
