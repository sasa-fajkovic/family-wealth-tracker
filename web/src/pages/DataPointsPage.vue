<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import PageShell from '../components/ui/PageShell.vue'
import { useRecords } from '../composables/useRecords'
import ItemPage from '../design/history/ItemPage.vue'
import '../design/wealth/wealth.css'

const route = useRoute()
const router = useRouter()
const { items, points, error, retry } = useRecords()
const item = computed(() => items.value.find(({ id }) => id === route.query.asset))

watch(() => !!points.value && !!route.query.asset && !item.value, unknown => { if (unknown) void router.replace('/analytics') }, { immediate: true })
watch(() => route.query.asset, () => window.scrollTo({ top: 0 }), { flush: 'post' })
</script>

<template>
  <PageShell class="insights wide-page wealth-page">
    <div v-if="error" class="mb-4 wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" @click="retry" />
    </div>
    <ItemPage v-if="item && points" :key="item.id" :item="item" :points="points" />
    <div v-else-if="!error" class="wealth-wait"><Skeleton height="24rem" border-radius="18px" /></div>
  </PageShell>
</template>
