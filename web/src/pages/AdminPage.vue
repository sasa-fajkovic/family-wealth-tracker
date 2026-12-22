<script setup lang="ts">
import { tr } from '../i18n'
import { isActiveItem } from '../utils/household'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Banknote, CreditCard, Landmark, ReceiptText, Settings2, Tags, Users } from '@lucide/vue'
import { provideInventory } from '../design/inventory'
import { usePlanningMonth } from '../composables/useBudgetMonth'
import MonthPicker from '../components/ui/MonthPicker.vue'
import Button from 'primevue/button'
import HouseholdBackup from '../components/admin/HouseholdBackup.vue'
import Tabs from 'primevue/tabs'
import TabPanels from 'primevue/tabpanels'
import TabPanel from 'primevue/tabpanel'
import AssetsTab from '../components/admin/AssetsTab.vue'
import ExpensesTab from '../components/admin/ExpensesTab.vue'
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

const adminViews = ['assets', 'debts', 'income', 'expenses', 'categories', 'people', 'account']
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
  const total = { asset: 0, 'cash-inflow': 0, liability: 0, expense: inventory.expenses.value.length, category: inventory.categories.value.length, person: inventory.people.value.length }
  for (const item of inventory.items.value) {
    const kind = kinds.get(item.category_id)
    if (kind && (kind === 'asset' || isActiveItem(item, month.value))) total[kind]++
  }
  return total
})
const assetTabRef = ref<CreateAction | null>(null)
const incomeTabRef = ref<CreateAction | null>(null)
const liabilityTabRef = ref<CreateAction | null>(null)
const expensesTabRef = ref<CreateAction | null>(null)
const categoriesTabRef = ref<CreateAction | null>(null)
const peopleTabRef = ref<CreateAction | null>(null)

const areas = computed(() => [
  { title: tr('assets'), label: tr('createAsset'), icon: Landmark, count: counts.value.asset, help: tr('accountsInvestmentsAndPropertyYouOwn') },
  { title: tr('debts'), label: tr('createDebt'), icon: CreditCard, count: counts.value.liability, help: tr('loansMortgagesAndCreditCardsYouRePaying') },
  { title: tr('income'), label: tr('addIncomeSource'), icon: Banknote, count: counts.value['cash-inflow'], help: tr('setYourUsualMonthlyIncomeAndConfirmEach') },
  { title: tr('expenses'), label: tr('addExpense'), icon: ReceiptText, count: counts.value.expense, help: tr('organizeYourExpensesAndSchedulePaymentsInBudget') },
  { title: tr('categories'), label: tr('addCategoryLabel'), icon: Tags, count: counts.value.category, help: tr('groupItemsByTypeTrySalaryUnderIncome') },
  { title: tr('people'), label: tr('addPerson'), icon: Users, count: counts.value.person, help: tr('seeWhoOwnsEachItemAndUpdateTheir') },
  { title: tr('settings'), label: '', icon: Settings2, count: null, help: tr('appearanceBackupsAndAccountAccess') },
])
const area = computed(() => areas.value[Number(activeTab.value)])
const createButtonLabel = computed(() => area.value.label)

async function openCreateDialog() {
  await nextTick()
  const actions: Record<string, CreateAction | null> = {
    '0': assetTabRef.value,
    '1': liabilityTabRef.value,
    '2': incomeTabRef.value,
    '3': expensesTabRef.value,
    '4': categoriesTabRef.value,
    '5': peopleTabRef.value,
  }
  actions[activeTab.value]?.openCreate()
}

watch([activeTab, () => route.query.add], async ([active, requested]) => {
  if (!requested || active === '6') return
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
      <MonthPicker v-if="Number(activeTab) < 4 || activeTab === '5'" :month="month" :label="$t('balanceMonth')" @select="selectMonth" />
      <Button v-if="area.count !== null" :label="createButtonLabel" icon="pi pi-plus" @click="openCreateDialog" />
    </header>
    <nav class="house-manage" :aria-label="$t('householdManagement')">
      <RouterLink v-for="(item,i) in areas" :key="item.title" :to="{path:'/admin', query:{ month, view:adminViews[i] }}" custom v-slot="{href,navigate}">
        <a :href="href" :aria-current="activeTab === String(i) ? 'page' : undefined" @click="navigate">
          <component :is="item.icon" aria-hidden="true" />
          <span>{{ item.title }}</span><b v-if="item.count !== null">{{ item.count }}</b>
        </a>
      </RouterLink>
    </nav>
    <HouseholdPreferences v-if="activeTab === '6'">
      <HouseholdBackup @legacy="importSingleFile" @imported="onImported" />
    </HouseholdPreferences>
    <div class="min-w-0">
      <Tabs v-model:value="activeTab" lazy class="wt-admin-tabs">
        <TabPanels class="!bg-transparent !p-0">
          <TabPanel value="0" class="!px-0 !py-4"><AssetsTab ref="assetTabRef" category-type="asset" /></TabPanel>
          <TabPanel value="1" class="!px-0 !py-4"><AssetsTab ref="liabilityTabRef" category-type="liability" /></TabPanel>
          <TabPanel value="2" class="!px-0 !py-4"><AssetsTab ref="incomeTabRef" category-type="cash-inflow" /></TabPanel>
          <TabPanel value="3" class="!px-0 !py-4"><ExpensesTab ref="expensesTabRef" /></TabPanel>
          <TabPanel value="4" class="!px-0 !py-4"><CategoriesTab ref="categoriesTabRef" /></TabPanel>
          <TabPanel value="5" class="!px-0 !py-4"><PeopleTab ref="peopleTabRef" :month="month" /></TabPanel>
          <TabPanel value="6" class="!px-0 !py-4"><AccountTab /></TabPanel>
        </TabPanels>
      </Tabs>
    </div>
    <ImportDialog v-model:visible="importDialogVisible" @imported="onImported" />
  </PageShell>
</template>
