<script setup lang="ts">
import PageShell from '../../components/ui/PageShell.vue'
import WealthTitle from './WealthTitle.vue'
import './wealth.css'

defineProps<{ bare?: boolean }>()
</script>

<template>
  <PageShell class="insights wide-page wealth-page">
    <WealthTitle v-if="!bare" />
    <slot />
  </PageShell>
</template>
