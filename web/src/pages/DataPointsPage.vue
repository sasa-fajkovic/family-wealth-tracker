<script setup lang="ts">
import DataPointsTab from '../components/admin/DataPointsTab.vue'
import PageShell from '../components/ui/PageShell.vue'
import SectionTabs from '../components/ui/SectionTabs.vue'
</script>

<template>
  <PageShell>
    <header class="house-title history-title">
      <h1 class="wt-page-title">{{ $t('balances') }}</h1>
      <SectionTabs />
    </header>
    <DataPointsTab />
  </PageShell>
</template>
