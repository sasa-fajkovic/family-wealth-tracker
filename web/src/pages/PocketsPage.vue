<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Plus } from '@lucide/vue'
import Button from 'primevue/button'
import { getPockets, getSummary, updatePocket } from '../api/client'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import PocketRow from '../components/budget/PocketRow.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { budgetVersion, refreshBudget, useBudgetMonth } from '../composables/useBudgetMonth'
import MonthTrend from '../design/MonthTrend.vue'
import { pocketsByMonth, type Amounts } from '../design/partTrend'
import { pocketColors } from '../design/planColors'
import { tr } from '../i18n'
import type { Pocket } from '../types/budget'
import { monthName } from '../utils/budget'
import { focusMonth } from '../utils/budgetInput'

const { show } = useActionDialog()
const { month, selectMonth, data, switching, error, reload } = useBudgetMonth()
const rows = computed(() => [...data.value?.pockets ?? []].sort((a, b) => b.balance_cents - a.balance_cents))
const total = computed(() => rows.value.reduce((sum, row) => sum + row.balance_cents, 0))
const color = computed(() => pocketColors(rows.value))
const archived = ref<Pocket[]>([])
const problem = ref('')
const recorded = shallowRef<Amounts>()
const trendError = ref('')
watch(budgetVersion, (_, __, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  getSummary({ range: 'max', planned: true }).show(summary => {
    if (!current) return
    recorded.value = pocketsByMonth(summary)
    trendError.value = ''
  }).catch(cause => { if (current) trendError.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheSelectedPeriod') })
  getPockets().show(pockets => { archived.value = pockets.filter(pocket => pocket.archived) }).catch(() => { archived.value = [] })
}, { immediate: true })

watch(data, (next, before) => {
  if (before && !before.pockets.length && next?.pockets.length && document.activeElement === document.body) focusMonth()
}, { flush: 'post' })

function add(event: Event) {
  show({ kind: 'budget', month: month.value, form: 'pocket' }, event.currentTarget as HTMLElement)
}
async function restore(id: string) {
  problem.value = ''
  try {
    await updatePocket(id, { archived: false })
    refreshBudget()
  } catch (cause) {
    problem.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}
</script>

<template>
  <BudgetLayout :month="month" :switching="switching" :data="data" @select="selectMonth">
    <p v-if="error || problem" role="alert" class="plan-error wide-top">{{ error || problem }} <Button v-if="error" :label="$t('retry')" text @click="reload" /></p>
    <p v-if="!data && !error" role="status" class="wide-top">{{ $t('loadingBudget') }}</p>
    <MonthTrend v-if="data && rows.length" :label="$t('allPocketsAtTheEndOf', { month: monthName(data.month) })" :name="$t('pockets')" :month="data.month" :cents="total" :recorded="recorded" :error="trendError" @select="selectMonth" />
    <div v-if="data" class="pockets-page wide-field">
      <section v-if="!rows.length" class="wt-card wt-empty">
        <h2 class="wt-empty-title">{{ $t('noPocketsYet') }}</h2>
        <p>{{ $t('pocketExplanation') }}</p>
        <Button @click="add"><Plus aria-hidden="true" />{{ $t('newPocket') }}</Button>
      </section>
      <ul v-else class="wt-card pocket-list" :aria-label="$t('pockets')">
        <PocketRow v-for="row in rows" :key="row.id" :row="row" :data="data" :color="color(row)" />
      </ul>
      <details v-if="archived.length" class="archived-pockets">
        <summary>{{ $t('archivedPockets', { count: archived.length }) }}</summary>
        <ul>
          <li v-for="pocket in archived" :key="pocket.id">{{ pocket.name }}
            <Button :label="$t('restore')" :aria-label="$t('restoreName', { name: pocket.name })" text @click="restore(pocket.id)" />
          </li>
        </ul>
      </details>
    </div>
  </BudgetLayout>
</template>

<style scoped>
.pockets-page { display: grid; align-content: start; gap: var(--panel-gap); }
.pocket-list { padding: .35rem var(--panel-pad); }
.archived-pockets { padding-inline: .3rem; color: var(--wt-text-muted); font-size: .88rem; }
.archived-pockets summary { width: fit-content; padding-block: .5rem; font-weight: 600; cursor: pointer; }
.archived-pockets li { display: flex; align-items: center; gap: .5rem; }
@media (max-width: 767px) { .pocket-list { padding-inline: .9rem; } }
</style>
