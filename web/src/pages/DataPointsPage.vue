<script setup lang="ts">
import { tr } from '../i18n'
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { getDataPoints } from '../api/client'
import PageShell from '../components/ui/PageShell.vue'
import { useDataRefresh } from '../composables/useDataRefresh'
import { historyItems } from '../design/history/history'
import { provideInventory } from '../design/inventory'
import History from '../design/wealth/History.vue'
import WealthTitle from '../design/wealth/WealthTitle.vue'
import '../design/wealth/wealth.css'
import type { DataPoint } from '../types'
import { currentMonth } from '../utils/budget'

const ItemPage = defineAsyncComponent(() => import('../design/history/ItemPage.vue'))
const route = useRoute()
const inventory = provideInventory(ref(currentMonth()))
const { dataPointsVersion } = useDataRefresh()
const points = shallowRef<DataPoint[]>()
const problem = ref('')
const open = ref(new Set<string>())
const items = computed(() => historyItems(inventory.items.value, inventory.categories.value, inventory.people.value))
const wealthTypes = computed(() => inventory.categories.value.filter(({ type }) => type === 'asset' || type === 'liability'))
const wealth = computed(() => items.value.filter(({ category }) => category && wealthTypes.value.includes(category)))
const item = computed(() => items.value.find(({ id }) => id === route.query.asset))
const error = computed(() => inventory.error.value || problem.value)
const ready = computed(() => !!points.value && !inventory.loading.value)
const list = computed(() => !item.value && !(route.query.asset && !ready.value))

let sequence = 0
async function load() {
  const id = ++sequence
  try {
    const result = await getDataPoints()
    if (id !== sequence) return
    points.value = result
    problem.value = ''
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
  <PageShell class="insights history-page" :class="{ 'wide-page wealth-page': list }">
    <WealthTitle v-if="list" />
    <div v-if="error" class="mb-4 wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" @click="retry" />
    </div>
    <template v-if="ready && points">
      <ItemPage v-if="item" :key="item.id" :item="item" :points="points" />
      <History v-else-if="inventory.items.value.length || !error" v-model:open="open" :items="wealth" :points="points" :people="inventory.people.value" :categories="wealthTypes" />
    </template>
    <div v-else-if="!error" class="wealth-wait"><Skeleton height="24rem" border-radius="18px" /></div>
  </PageShell>
</template>

<style scoped>
.history-page :deep(.chip) { display: inline-block; padding: .15rem .6rem; border-radius: 1rem; font-size: .75rem; font-weight: 600; line-height: 1.4; white-space: nowrap; background: var(--wt-surface-border); color: var(--wt-control-text); }
</style>
