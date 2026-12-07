<script setup lang="ts">
import ConfirmDialog from 'primevue/confirmdialog'
import DataPointsTab from '../components/admin/DataPointsTab.vue'
import PageShell from '../components/ui/PageShell.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import SectionTabs from '../components/ui/SectionTabs.vue'
</script>

<template>
  <PageShell>
    <ConfirmDialog />
    <PageHeader title="Balances" />
    <SectionTabs />
    <p class="wt-page-description mb-4">Review or delete individual recorded entries here, including future-dated plans. To correct a value, select its month in Balances › Update. Future-month entries are treated as planned values.</p>
    <DataPointsTab />
  </PageShell>
</template>
