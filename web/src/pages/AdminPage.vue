<script setup lang="ts">
import { tr } from '../i18n'
import { isActiveItem } from '../utils/household'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter, type RouteLocation } from 'vue-router'
import { Banknote, BookText, CreditCard, Landmark, Settings2, Tags, Users } from '@lucide/vue'
import { useMonthLink } from '../composables/chosenMonth'
import { provideInventory } from '../composables/useInventory'
import { currentMonth } from '../utils/budget'
import Button from 'primevue/button'
import HouseholdBackup from '../components/admin/HouseholdBackup.vue'
import AssetsTab from '../components/admin/AssetsTab.vue'
import CategoriesTab from '../components/admin/CategoriesTab.vue'
import LedgerTab from '../components/admin/LedgerTab.vue'
import PeopleTab from '../components/admin/PeopleTab.vue'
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
  const kinds = new Map(inventory.categories.value.map(row => [row.id, row.type]))
  const total = { asset: 0, 'cash-inflow': 0, liability: 0, category: inventory.categories.value.length, person: inventory.people.value.length }
  for (const item of inventory.items.value) {
    const kind = kinds.get(item.category_id)
    if (kind && kind !== 'expense' && (kind === 'asset' || isActiveItem(item, inventory.month.value))) total[kind]++
  }
  return total
})
const tab = ref<{ openCreate: () => void }>()

const areas = computed(() => [
  { view: 'assets', title: tr('assets'), label: '', icon: Landmark, count: counts.value.asset, help: tr('accountsInvestmentsAndPropertyYouOwn') },
  { view: 'debts', title: tr('debts'), label: '', icon: CreditCard, count: counts.value.liability, help: tr('loansMortgagesAndCreditCardsYouRePaying') },
  { view: 'income', title: tr('income'), label: '', icon: Banknote, count: counts.value['cash-inflow'], help: tr('incomeSourcesHelp') },
  { view: 'categories', title: tr('categories'), label: tr('addCategoryLabel'), icon: Tags, count: counts.value.category, help: tr('groupItemsByTypeTrySalaryUnderIncome') },
  { view: 'people', title: tr('people'), label: tr('addPerson'), icon: Users, count: counts.value.person, help: tr('seeWhoOwnsEachItemAndUpdateTheir') },
  { view: 'ledger', title: tr('ledger'), label: '', icon: BookText, count: null, help: tr('everyAmountAndMove') },
  { view: 'account', title: tr('settings'), label: '', icon: Settings2, count: null, help: tr('appearanceBackupsAndAccountAccess') },
])
const areaOf = (page?: Pick<RouteLocation, 'path' | 'query'>) => areas.value.find(({ view }) => view === (page?.path === '/ledger' ? 'ledger' : page?.query.view))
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
      <PageLink v-for="item in areas" :key="item.title" :to="item.view === 'ledger' ? monthLink('/ledger') : {path:'/admin', query:{ view:item.view }}" :current="view === item.view" :chosen="chosen === item.view">
        <component :is="item.icon" aria-hidden="true" />
        <span>{{ item.title }}</span><b v-if="item.count !== null">{{ item.count }}</b>
      </PageLink>
    </nav>
    <HouseholdPreferences v-if="view === 'account'">
      <HouseholdBackup @legacy="importSingleFile" @imported="onImported" />
    </HouseholdPreferences>
    <div :key="view" class="min-w-0 py-4">
      <AssetsTab v-if="view === 'assets'" ref="tab" category-type="asset" />
      <AssetsTab v-else-if="view === 'debts'" ref="tab" category-type="liability" />
      <AssetsTab v-else-if="view === 'income'" ref="tab" category-type="cash-inflow" />
      <CategoriesTab v-else-if="view === 'categories'" ref="tab" />
      <PeopleTab v-else-if="view === 'people'" ref="tab" />
      <LedgerTab v-else-if="view === 'ledger'" />
      <AccountTab v-else />
    </div>
    <ImportDialog v-model:visible="importDialogVisible" @imported="onImported" />
  </PageShell>
</template>
