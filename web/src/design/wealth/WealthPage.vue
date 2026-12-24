<script setup lang="ts">
import PageShell from '../../components/ui/PageShell.vue'
import WealthTitle from './WealthTitle.vue'
import './wealth.css'
</script>

<template>
  <PageShell class="insights wide-page wealth-page">
    <WealthTitle />
    <slot />
  </PageShell>
</template>
