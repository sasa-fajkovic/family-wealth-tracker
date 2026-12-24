<script setup lang="ts">
import PageShell from '../../components/ui/PageShell.vue'
import SectionTabs from '../../components/ui/SectionTabs.vue'
import IdeaSwitch from './IdeaSwitch.vue'
import './wealth.css'
</script>

<template>
  <PageShell class="insights wide-page wealth-idea">
    <header class="wide-top wealth-title">
      <h1 class="wt-page-title">{{ $t('wealth') }}</h1>
      <SectionTabs />
      <IdeaSwitch />
    </header>
    <slot />
  </PageShell>
</template>
