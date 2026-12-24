<script setup lang="ts">
import { tr } from '../i18n'
import { isActiveItem } from '../utils/household'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Banknote, CreditCard, Landmark, Settings2, Tags, Users } from '@lucide/vue'
import { provideInventory } from '../composables/useInventory'
import { currentMonth } from '../utils/budget'
import Button from 'primevue/button'
import HouseholdBackup from '../components/admin/HouseholdBackup.vue'
import AssetsTab from '../components/admin/AssetsTab.vue'
import CategoriesTab from '../components/admin/CategoriesTab.vue'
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
  { view: 'assets', title: tr('assets'), label: tr('createAsset'), icon: Landmark, count: counts.value.asset, help: tr('accountsInvestmentsAndPropertyYouOwn') },
  { view: 'debts', title: tr('debts'), label: tr('createDebt'), icon: CreditCard, count: counts.value.liability, help: tr('loansMortgagesAndCreditCardsYouRePaying') },
  { view: 'income', title: tr('income'), label: tr('addIncomeSource'), icon: Banknote, count: counts.value['cash-inflow'], help: tr('incomeSourcesHelp') },
  { view: 'categories', title: tr('categories'), label: tr('addCategoryLabel'), icon: Tags, count: counts.value.category, help: tr('groupItemsByTypeTrySalaryUnderIncome') },
  { view: 'people', title: tr('people'), label: tr('addPerson'), icon: Users, count: counts.value.person, help: tr('seeWhoOwnsEachItemAndUpdateTheir') },
  { view: 'account', title: tr('settings'), label: '', icon: Settings2, count: null, help: tr('appearanceBackupsAndAccountAccess') },
])
const area = computed(() => areas.value.find(item => item.view === String(route.query.view)) ?? areas.value[0])
const view = computed(() => area.value.view)
const chosen = computed(() => areas.value.find(item => item.view === aimed.value?.query.view)?.view ?? view.value)
const createButtonLabel = computed(() => area.value.label)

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
      <Button v-if="area.count !== null" :label="createButtonLabel" icon="pi pi-plus" @click="openCreateDialog" />
    </header>
    <nav class="house-manage" :aria-label="$t('householdManagement')">
      <PageLink v-for="item in areas" :key="item.title" :to="{path:'/admin', query:{ view:item.view }}" :current="view === item.view" :chosen="chosen === item.view">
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
      <AccountTab v-else />
    </div>
    <ImportDialog v-model:visible="importDialogVisible" @imported="onImported" />
  </PageShell>
</template>
