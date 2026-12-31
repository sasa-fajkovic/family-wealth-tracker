<script setup lang="ts">
import { tr } from '../i18n'
import { isActiveItem, isPocketOpen } from '../utils/household'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter, type RouteLocation } from 'vue-router'
import { Banknote, BookText, Landmark, PiggyBank, Settings2, Tags, Users } from '@lucide/vue'
import { getPockets } from '../api/client'
import { useMonthLink } from '../composables/chosenMonth'
import { budgetVersion } from '../composables/useBudgetMonth'
import { provideInventory } from '../composables/useInventory'
import type { Pocket } from '../types/budget'
import { currentMonth } from '../utils/budget'
import Button from 'primevue/button'
import HouseholdBackup from '../components/admin/HouseholdBackup.vue'
import AssetsTab from '../components/admin/AssetsTab.vue'
import CategoriesTab from '../components/admin/CategoriesTab.vue'
import LedgerTab from '../components/admin/LedgerTab.vue'
import PeopleTab from '../components/admin/PeopleTab.vue'
import PocketsTab from '../components/admin/PocketsTab.vue'
import HouseholdPreferences from '../design/HouseholdPreferences.vue'
import AccountTab from '../components/admin/AccountTab.vue'
import ImportDialog from '../components/admin/ImportDialog.vue'
import PageLink from '../components/ui/PageLink.vue'
import PageShell from '../components/ui/PageShell.vue'
import { aimed } from '../router/pages'
import { useDataRefresh } from '../composables/useDataRefresh'

const { notifyReferenceDataChanged, notifyDataPointsChanged } = useDataRefresh()

const route = useRoute()
const router = useRouter()
const monthLink = useMonthLink()
const inventory = provideInventory(ref(currentMonth()))
const counts = computed(() => {
  const income = new Set(inventory.categories.value.filter(({ type }) => type === 'cash-inflow').map(({ id }) => id))
  const active = inventory.items.value.filter(item => isActiveItem(item, inventory.month.value))
  const sources = active.filter(item => income.has(item.category_id)).length
  return { income: sources, wealth: active.length - sources, category: inventory.categories.value.length, person: inventory.people.value.length }
})
const pockets = shallowRef<Pocket[]>()
watch(budgetVersion, (_, __, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  getPockets().show(result => { if (current) pockets.value = result }).catch(() => undefined)
}, { immediate: true })
const activePockets = computed(() => pockets.value?.filter(pocket => isPocketOpen(pocket, currentMonth())).length ?? null)
const nothingIn = (count: number) => !count && !inventory.loading.value && !inventory.error.value
const tab = ref<{ openCreate: () => void }>()

const areas = computed(() => [
  { view: 'assets', title: tr('assetsAndDebts'), label: '', icon: Landmark, tone: 'blue', count: counts.value.wealth, help: tr('assetsAndDebtsHelp') },
  { view: 'pockets', title: tr('pockets'), label: activePockets.value === 0 ? '' : tr('addPocket'), icon: PiggyBank, tone: 'fund', count: activePockets.value, help: tr('pocketsHelp') },
  { view: 'income', title: tr('income'), label: '', icon: Banknote, tone: 'in', count: counts.value.income, help: tr('incomeSourcesHelp') },
  { view: 'categories', title: tr('categories'), label: nothingIn(counts.value.category) ? '' : tr('addCategoryLabel'), icon: Tags, tone: 'out', count: counts.value.category, help: tr('groupItemsByTypeTrySalaryUnderIncome') },
  { view: 'people', title: tr('people'), label: nothingIn(counts.value.person) ? '' : tr('addPerson'), icon: Users, tone: 'pink', count: counts.value.person, help: tr('seeWhoOwnsEachItemAndUpdateTheir') },
  { view: 'ledger', title: tr('ledger'), label: '', icon: BookText, tone: 'gold', count: null, help: tr('everyAmountAndMove') },
  { view: 'account', title: tr('settings'), label: '', icon: Settings2, tone: 'teal', count: null, help: tr('appearanceBackupsAndAccountAccess') },
])
const ownPage: Record<string, string> = { pockets: '/pockets', ledger: '/ledger' }
const areaOf = (page?: Pick<RouteLocation, 'path' | 'query'>) => {
  const wanted = Object.keys(ownPage).find(view => ownPage[view] === page?.path) ?? page?.query.view
  return areas.value.find(({ view }) => view === (wanted === 'debts' ? 'assets' : wanted))
}
const area = computed(() => areaOf(route) ?? areas.value[0])
const view = computed(() => area.value.view)
const chosen = computed(() => areaOf(aimed.value)?.view ?? view.value)

async function openCreateDialog() {
  await nextTick()
  tab.value?.openCreate()
}

watch([view, () => route.query.add], async ([active, requested]) => {
  if (!requested || active === 'account') return
  await openCreateDialog()
  await router.replace({ query: { ...route.query, add: undefined } })
}, { immediate: true, flush: 'post' })

const backupVisible = ref(false)
const importDialogVisible = ref(false)

function importSingleFile() {
  backupVisible.value = false
  importDialogVisible.value = true
}

function onImported() {
  notifyReferenceDataChanged()
  notifyDataPointsChanged()
}
</script>

<template>
  <PageShell class="house-admin">
    <header class="house-title">
      <div>
        <h1 class="wt-page-title">{{ area.title }}</h1>
        <p>{{ area.help }}</p>
      </div>
      <Button v-if="area.label" :label="area.label" icon="pi pi-plus" severity="secondary" outlined @click="openCreateDialog" />
    </header>
    <nav class="house-manage" :aria-label="$t('householdManagement')">
      <PageLink v-for="item in areas" :key="item.title" :to="ownPage[item.view] ? monthLink(ownPage[item.view]) : {path:'/admin', query:{ view:item.view }}" :current="view === item.view" :chosen="chosen === item.view">
        <component :is="item.icon" aria-hidden="true" :style="{ color: `color-mix(in srgb, var(--chart-${item.tone}) 75%, var(--wt-text))` }" />
        <span>{{ item.title }}</span><b v-if="item.count !== null">{{ item.count }}</b>
      </PageLink>
    </nav>
    <HouseholdPreferences v-if="view === 'account'">
      <HouseholdBackup @legacy="importSingleFile" @imported="onImported" />
    </HouseholdPreferences>
    <div :key="view" class="min-w-0 py-4">
      <AssetsTab v-if="view === 'assets'" ref="tab" />
      <PocketsTab v-else-if="view === 'pockets'" ref="tab" :pockets="pockets" />
      <AssetsTab v-else-if="view === 'income'" ref="tab" income />
      <CategoriesTab v-else-if="view === 'categories'" ref="tab" />
      <PeopleTab v-else-if="view === 'people'" ref="tab" />
      <LedgerTab v-else-if="view === 'ledger'" />
      <AccountTab v-else />
    </div>
    <ImportDialog v-model:visible="importDialogVisible" @imported="onImported" />
  </PageShell>
</template>
