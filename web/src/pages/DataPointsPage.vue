<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { getDataPoints, getSummary } from '../api/client'
import PageShell from '../components/ui/PageShell.vue'
import { useDataRefresh } from '../composables/useDataRefresh'
import ItemPage from '../design/history/ItemPage.vue'
import { historyItems } from '../design/history/history'
import { provideInventory } from '../composables/useInventory'
import History from '../design/wealth/History.vue'
import WealthTitle from '../design/wealth/WealthTitle.vue'
import '../design/wealth/wealth.css'
import type { DataPoint } from '../types'
import { currentMonth } from '../utils/budget'
import { pocketEntries } from '../utils/pocketWealth'

const route = useRoute()
const inventory = provideInventory(ref(currentMonth()))
const { dataPointsVersion } = useDataRefresh()
const points = shallowRef<DataPoint[]>()
const pockets = shallowRef<ReturnType<typeof pocketEntries>>()
const problem = ref('')
const open = ref(new Set<string>())
const items = computed(() => historyItems(inventory.items.value, inventory.categories.value, inventory.people.value))
const wealthTypes = computed(() => inventory.categories.value.filter(({ type }) => type === 'asset' || type === 'liability'))
const wealth = computed(() => items.value.filter(({ category }) => category && wealthTypes.value.includes(category)))
const item = computed(() => items.value.find(({ id }) => id === route.query.asset))
const error = computed(() => inventory.error.value || problem.value)
const ready = computed(() => !!points.value && !!pockets.value && !inventory.loading.value)
const list = computed(() => !item.value && !(route.query.asset && !ready.value))

let sequence = 0
async function load() {
  const id = ++sequence
  try {
    await Promise.all([
      getDataPoints().show(result => { if (id === sequence) points.value = result }),
      getSummary({ range: 'max', planned: true }).show(result => { if (id === sequence) pockets.value = pocketEntries(result) }),
    ])
    if (id === sequence) problem.value = ''
  } catch (e) {
    if (id === sequence) problem.value = e instanceof Error ? e.message : tr('unexpectedError')
  }
}
function retry() {
  void load()
  inventory.refresh()
}
watch(dataPointsVersion, load, { immediate: true })
watch(() => route.query.asset, () => window.scrollTo({ top: 0 }), { flush: 'post' })
</script>

<template>
  <PageShell class="insights history-page wide-page wealth-page">
    <WealthTitle v-if="list" />
    <div v-if="error" class="mb-4 wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" @click="retry" />
    </div>
    <template v-if="ready && points && pockets">
      <ItemPage v-if="item" :key="item.id" :item="item" :points="points" />
      <History v-else-if="inventory.items.value.length || !error" v-model:open="open" :items="[...wealth, ...pockets.items]" :points="[...points, ...pockets.points]" :people="inventory.people.value" :categories="[...wealthTypes, ...pockets.categories]" />
    </template>
    <div v-else-if="!error" class="wealth-wait"><Skeleton height="24rem" border-radius="18px" /></div>
  </PageShell>
</template>

<style scoped>
.history-page :deep(.chip) { display: inline-block; padding: .15rem .6rem; border-radius: 1rem; font-size: .75rem; font-weight: 600; line-height: 1.4; white-space: nowrap; background: var(--wt-surface-border); color: var(--wt-control-text); }
</style>
