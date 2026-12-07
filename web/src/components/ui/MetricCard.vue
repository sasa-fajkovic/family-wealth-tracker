<script setup lang="ts">
import Skeleton from 'primevue/skeleton'

withDefaults(defineProps<{
  label: string
  value: string
  note?: string
  tone?: 'neutral' | 'positive' | 'negative'
  loading?: boolean
}>(), { note: '', tone: 'neutral' })
</script>

<template>
  <div class="wt-metric-card">
    <p class="wt-metric-label">{{ label }}</p>
    <Skeleton v-if="loading" width="70%" height="1.65rem" />
    <p v-else class="wt-metric-value" :class="`wt-tone-${tone}`"><slot name="value">{{ value }}</slot></p>
    <p v-if="note && !loading" class="wt-metric-note">{{ note }}</p>
    <slot />
  </div>
</template>
