<script setup lang="ts">
import { isActiveItem } from '../utils/household'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Banknote, CreditCard, Landmark, Settings2, Tags, Users } from '@lucide/vue'
import { provideInventory } from '../design/inventory'
import { usePlanningMonth } from '../composables/useBudgetMonth'
import MonthPicker from '../components/ui/MonthPicker.vue'
import Button from 'primevue/button'
import HouseholdBackup from '../components/admin/HouseholdBackup.vue'
import Tabs from 'primevue/tabs'
import TabPanels from 'primevue/tabpanels'
import TabPanel from 'primevue/tabpanel'
import AssetsTab from '../components/admin/AssetsTab.vue'
import CategoriesTab from '../components/admin/CategoriesTab.vue'
import PeopleTab from '../components/admin/PeopleTab.vue'
import HouseholdPreferences from '../design/HouseholdPreferences.vue'
import AccountTab from '../components/admin/AccountTab.vue'
import ImportDialog from '../components/admin/ImportDialog.vue'
import PageShell from '../components/ui/PageShell.vue'
import { useDataRefresh } from '../composables/useDataRefresh'

const { notifyReferenceDataChanged, notifyDataPointsChanged } = useDataRefresh()

type CreateAction = {
  openCreate: () => void
}

const adminViews = ['assets', 'debts', 'income', 'categories', 'people', 'account']
const route = useRoute()
const router = useRouter()
const { month, selectMonth } = usePlanningMonth()
const inventory = provideInventory(month)
const activeTab = computed({
  get: () => String(Math.max(0, adminViews.indexOf(String(route.query.view)))),
  set: (value: string) => {
    void router.push({ query: { month: month.value, view: adminViews[Number(value)] } })
  },
})
const counts = computed(() => {
  const kinds = new Map(inventory.categories.value.map(row => [row.id, row.type]))
  const total = { asset: 0, 'cash-inflow': 0, liability: 0, category: inventory.categories.value.length, person: inventory.people.value.length }
  for (const item of inventory.items.value) {
    const kind = kinds.get(item.category_id)
    if (kind && (kind === 'asset' || isActiveItem(item, month.value))) total[kind]++
  }
  return total
})
const assetTabRef = ref<CreateAction | null>(null)
const incomeTabRef = ref<CreateAction | null>(null)
const liabilityTabRef = ref<CreateAction | null>(null)
const categoriesTabRef = ref<CreateAction | null>(null)
const peopleTabRef = ref<CreateAction | null>(null)

const areas = computed(() => [
  { title: 'Assets', label: 'Asset', icon: Landmark, count: counts.value.asset, help: 'Accounts, investments and property you own.' },
  { title: 'Debts', label: 'Debt', icon: CreditCard, count: counts.value.liability, help: 'Loans, mortgages and credit cards you’re paying off.' },
  { title: 'Income', label: 'Income source', icon: Banknote, count: counts.value['cash-inflow'], help: 'Where money actually comes from. Plan future income in Budget.' },
  { title: 'Categories', label: 'Category', icon: Tags, count: counts.value.category, help: 'Group your accounts, debts and income for your charts.' },
  { title: 'People', label: 'Person', icon: Users, count: counts.value.person, help: 'See who owns each item and update their balances.' },
  { title: 'Settings', label: '', icon: Settings2, count: null, help: 'Appearance, backups and account access.' },
])
const area = computed(() => areas.value[Number(activeTab.value)])
const createButtonLabel = computed(() => 'Add ' + area.value.label.toLowerCase())

async function openCreateDialog() {
  await nextTick()
  const actions: Record<string, CreateAction | null> = {
    '0': assetTabRef.value,
    '1': liabilityTabRef.value,
    '2': incomeTabRef.value,
    '3': categoriesTabRef.value,
    '4': peopleTabRef.value,
  }
  actions[activeTab.value]?.openCreate()
}

watch([activeTab, () => route.query.add], async ([active, requested]) => {
  if (!requested || active === '5') return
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
      <MonthPicker v-if="Number(activeTab) < 3 || activeTab === '4'" :month="month" label="Balance month" @select="selectMonth" />
      <Button v-if="area.count !== null" :label="createButtonLabel" icon="pi pi-plus" @click="openCreateDialog" />
    </header>
    <nav class="house-manage" aria-label="Household management">
      <RouterLink v-for="(item,i) in areas" :key="item.title" :to="{path:'/admin', query:{ month, view:adminViews[i] }}" custom v-slot="{href,navigate}">
        <a :href="href" :aria-current="activeTab === String(i) ? 'page' : undefined" @click="navigate">
          <component :is="item.icon" aria-hidden="true" />
          <span>{{ item.title }}</span><b v-if="item.count !== null">{{ item.count }}</b>
        </a>
      </RouterLink>
    </nav>
    <div v-if="activeTab === '3'" class="house-callout">
      <span>Budget categories</span>
      <RouterLink :to="{ path: '/budget', query: { month, focus: 'income' } }">Income</RouterLink>
      <RouterLink :to="{ path: '/budget', query: { month, focus: 'costs' } }">Costs</RouterLink>
    </div>
    <HouseholdPreferences v-if="activeTab === '5'">
      <HouseholdBackup @legacy="importSingleFile" @imported="onImported" />
    </HouseholdPreferences>
    <div class="min-w-0">
      <Tabs v-model:value="activeTab" lazy class="wt-admin-tabs">
        <TabPanels class="!bg-transparent !p-0">
          <TabPanel value="0" class="!px-0 !py-4"><AssetsTab ref="assetTabRef" category-type="asset" /></TabPanel>
          <TabPanel value="1" class="!px-0 !py-4"><AssetsTab ref="liabilityTabRef" category-type="liability" /></TabPanel>
          <TabPanel value="2" class="!px-0 !py-4"><AssetsTab ref="incomeTabRef" category-type="cash-inflow" /></TabPanel>
          <TabPanel value="3" class="!px-0 !py-4"><CategoriesTab ref="categoriesTabRef" /></TabPanel>
          <TabPanel value="4" class="!px-0 !py-4"><PeopleTab ref="peopleTabRef" :month="month" /></TabPanel>
          <TabPanel value="5" class="!px-0 !py-4"><AccountTab /></TabPanel>
        </TabPanels>
      </Tabs>
    </div>
    <ImportDialog v-model:visible="importDialogVisible" @imported="onImported" />
  </PageShell>
</template>
