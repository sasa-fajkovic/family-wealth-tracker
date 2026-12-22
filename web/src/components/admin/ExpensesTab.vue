<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pencil, Plus, Search, Trash2 } from '@lucide/vue'
import Select from 'primevue/select'
import Message from 'primevue/message'
import { deleteExpense } from '../../api/client'
import { inventoryKey } from '../../design/inventory'
import { budgetMoney, monthName } from '../../utils/budget'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import type { HouseholdExpense } from '../../types'
import Glyph from '../../design/Glyph.vue'
import ActionLink from '../ui/ActionLink.vue'
import EmptyState from '../ui/EmptyState.vue'
import ExpenseDialog from './ExpenseDialog.vue'

const { expenses, categories, month, error, loading, refresh } = inject(inventoryKey)!
const { notifyReferenceDataChanged } = useDataRefresh()
const confirmDanger = useDangerConfirm()
const route = useRoute()
const selected = ref<string>()
watch(() => route.query.category, id => { selected.value = typeof id === 'string' ? id : undefined }, { immediate: true })
const search = ref('')
const problem = ref('')
const dialog = ref<{ item?: HouseholdExpense }>()
const groups = computed(() => categories.value.filter(c => c.type === 'expense'))
const rows = computed(() => {
  const index = new Map(groups.value.map(c => [c.id, c]))
  const query = search.value.trim().toLowerCase()
  return expenses.value.flatMap(item => {
    const category = index.get(item.category_id)
    if (!category || (selected.value && category.id !== selected.value)) return []
    if (query && !(category.name + ' ' + item.name).toLowerCase().includes(query)) return []
    return [{ item, category, amount: item.payments.reduce((n, p) => n + p.amount_cents, 0) }]
  }).sort((a, b) => a.category.name.localeCompare(b.category.name) || a.item.name.localeCompare(b.item.name))
})

function openCreate() {
  dialog.value = {}
}
defineExpose({ openCreate })

async function remove(item: HouseholdExpense) {
  problem.value = ''
  if (!await confirmDanger({
    title: tr('delete') + item.name + '”?', review: tr('thisExpenseHasNoBudgetPayments'),
    message: tr('thisWillPermanentlyDeleteTheExpenseFromHousehold'), action: tr('deletePermanently'),
  })) return
  try {
    await deleteExpense(item.id)
    notifyReferenceDataChanged()
  } catch (e) {
    problem.value = e instanceof Error ? e.message : tr('couldNotDeleteThisExpense')
  }
}
</script>

<template>
  <div class="house-tools">
    <label class="house-search"><Search /><input v-model="search" type="search" :placeholder="$t('searchExpenses')" :aria-label="$t('findAnExpense')" /></label>
    <Select v-model="selected" :options="groups" :aria-label="$t('filterByCategory')" :placeholder="$t('allCategories')"
      option-label="name" option-value="id" show-clear />
  </div>
  <Message v-if="error || problem" severity="error">{{ error || problem }} <button v-if="error" @click="refresh">{{ $t('retry') }}</button></Message>
  <p v-if="loading" role="status">{{ $t('loadingExpenses') }}</p>
  <EmptyState v-else-if="!error && !expenses.length" icon="pi pi-receipt" :title="$t('noExpensesYet')">
    {{ $t('addAnExpenseHereOrInBudgetYou') }}
  </EmptyState>
  <div v-else-if="!error" class="house-members house-categories">
    <article v-for="{ item, category, amount } in rows" :key="item.id" class="wt-card member-card" :style="{ '--tint': category.color }">
      <header>
        <Glyph type="costs" :name="item.name" :color="category.color" :item-color="item.icon_color" :icon="item.icon ?? category.icon" />
        <div><h2>{{ item.name }}</h2><p>{{ category.name }}</p></div>
        <button type="button" :aria-label="$t('editExpense') + ' ' + item.name" @click="dialog = { item }"><Pencil /></button>
        <button v-if="!item.linked" type="button" :aria-label="$t('deleteExpense') + ' ' + item.name" class="remove" @click="remove(item)"><Trash2 /></button>
      </header>
      <div class="expense-amount">
        <span>{{ monthName(month) }}</span>
        <strong v-if="item.payments.length">{{ budgetMoney(amount) }}</strong>
        <span v-else>{{ $t('noPaymentPlanned') }}</span>
      </div>
      <footer>
        <ActionLink v-for="(payment, i) of item.payments" :key="payment.id" :to="{path:'/budget', query:{ month, item:payment.id }}">
          <Pencil />{{ $t('editPayment') }} {{ item.payments.length > 1 ? i + 1 : '' }}
        </ActionLink>
        <ActionLink v-if="!item.payments.length" :to="{path:'/budget', query:{ month, add:'cost', expense:item.id }}">
          <Plus />{{ $t('addToBudget') }}
        </ActionLink>
      </footer>
    </article>
    <p v-if="!rows.length">{{ $t('noMatchingExpenses') }} <button class="copy-amount" type="button" @click="search = ''; selected = undefined">{{ $t('clearFilters') }}</button></p>
  </div>
  <ExpenseDialog v-if="dialog" :item="dialog.item" :category="selected" @close="dialog = undefined" />
</template>

<style scoped>
.expense-amount { display: grid; gap: .25rem; padding: 1rem 0; color: var(--wt-text-muted); font-size: .86rem; }
.expense-amount strong { font-size: 1.45rem; color: var(--wt-text); font-variant-numeric: tabular-nums; }
footer { flex-wrap: wrap; }
</style>
