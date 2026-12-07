<script setup lang="ts">
import { onMounted } from 'vue'
import ConfirmDialog from 'primevue/confirmdialog'
import DataPointsTab from '../components/admin/DataPointsTab.vue'
import PageShell from '../components/ui/PageShell.vue'
import PageHeader from '../components/ui/PageHeader.vue'

onMounted(() => {
  document.title = 'History / Corrections — WealthTrack'
})
</script>

<template>
  <PageShell>
    <ConfirmDialog />
    <PageHeader
      title="History / Corrections"
      description="Review or delete individual recorded entries here, including future-dated plans. To correct a value, select its month in Monthly Update. Future-month entries are treated as planned values."
    />
    <DataPointsTab />
  </PageShell>
</template>
