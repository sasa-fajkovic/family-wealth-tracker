<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeftRight, Plus } from '@lucide/vue'
import Button from 'primevue/button'
import { getBudgetState, updatePocket } from '../api/client'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import PocketRow from '../components/budget/PocketRow.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { budgetVersion, refreshBudget, useBudgetMonth } from '../composables/useBudgetMonth'
import { pocketColors } from '../design/planColors'
import { tr } from '../i18n'
import type { Pocket } from '../types/budget'
import { budgetMoney, monthName } from '../utils/budget'
import { pocketPlaces } from '../utils/budgetAmounts'
import { revealElement } from '../utils/reveal'

const route = useRoute()
const router = useRouter()
const { show } = useActionDialog()
const { month, selectMonth, data, switching, error, reload } = useBudgetMonth()
const rows = computed(() => data.value?.pockets ?? [])
const total = computed(() => rows.value.reduce((sum, row) => sum + row.balance_cents, 0))
const places = computed(() => pocketPlaces(rows.value))
const color = computed(() => pocketColors(rows.value))
const archived = ref<Pocket[]>([])
const problem = ref('')
watch(budgetVersion, async () => {
  archived.value = await getBudgetState().then(({ budget }) => budget.pockets.filter(pocket => pocket.archived), () => [])
}, { immediate: true })

const opened = reactive<Record<string, boolean>>({})
const wanted = ref<string>()
watch([() => route.query.pocket, () => !!data.value && !switching.value], ([pocket, ready]) => {
  if (!ready || !pocket) return
  void router.replace({ query: { month: month.value } })
  wanted.value = String(pocket)
  opened[wanted.value] = true
}, { immediate: true })
async function reveal(id: string) {
  if (id !== wanted.value) return
  wanted.value = undefined
  await nextTick()
  const row = document.querySelector<HTMLElement>(`[data-pocket="${CSS.escape(id)}"]`)
  if (row) void revealElement(row, { focus: row.querySelector('button') })
}
function openForm(form: 'pocket' | 'move', event: Event) {
  show({ kind: 'budget', month: month.value, form }, event.currentTarget as HTMLElement)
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
    <template v-if="data" #tools>
      <Button v-if="rows.length" severity="secondary" outlined @click="openForm('move', $event)"><ArrowLeftRight aria-hidden="true" />{{ $t('moveMoney') }}</Button>
      <Button @click="openForm('pocket', $event)"><Plus aria-hidden="true" />{{ $t('newPocket') }}</Button>
    </template>
    <p v-if="error || problem" role="alert" class="plan-error">{{ error || problem }} <Button v-if="error" :label="$t('retry')" text @click="reload" /></p>
    <p v-if="!data && !error" role="status">{{ $t('loadingBudget') }}</p>
    <div v-if="data" class="pockets-page">
      <p v-if="rows.length" class="wt-card pocket-total">
        <span>{{ $t('allPocketsAtTheEndOf', { month: monthName(data.month) }) }}</span>
        <strong :class="{ short: total < 0 }">{{ budgetMoney(total) }}</strong>
      </p>
      <section v-else class="wt-card wt-empty">
        <h2 class="wt-empty-title">{{ $t('noPocketsYet') }}</h2>
        <p>{{ $t('pocketExplanation') }}</p>
      </section>
      <section v-for="place in places" :key="place.name" class="wt-card pocket-place" :aria-label="place.name || $t('pockets')">
        <h2 v-if="places.length > 1 || place.name"><span>{{ place.name ? $t('keptIn', { name: place.name }) : $t('noPlaceSet') }}</span><b>{{ budgetMoney(place.total) }}</b></h2>
        <ul>
          <PocketRow v-for="row in place.rows" :key="row.id" :row="row" :data="data" :color="color(row)" v-model:open="opened[row.id]" @loaded="reveal(row.id)" />
        </ul>
      </section>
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
.pockets-page { display: grid; gap: var(--budget-gap); }
.pocket-total { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .2rem 1rem; padding: 1rem var(--panel-pad); font-weight: 600; }
.pocket-total strong { font-size: 1.7rem; font-weight: 670; letter-spacing: -.04em; line-height: 1.25; font-variant-numeric: tabular-nums; }
.pocket-place { padding: .35rem var(--panel-pad); }
.pocket-place h2 { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; padding: .6rem 0 .5rem; border-bottom: 1px solid var(--wt-surface-border); font-size: .93rem; font-weight: 650; overflow-wrap: anywhere; }
.pocket-place h2 b { font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
.archived-pockets { padding-inline: .3rem; color: var(--wt-text-muted); font-size: .88rem; }
.archived-pockets summary { width: fit-content; padding-block: .5rem; font-weight: 600; cursor: pointer; }
.archived-pockets li { display: flex; align-items: center; gap: .5rem; }
@media (max-width: 767px) {
  .pocket-total { padding: .8rem .9rem; font-size: .9rem; }
  .pocket-total strong { font-size: 1.5rem; }
  .pocket-place { padding-inline: .9rem; }
}
</style>
