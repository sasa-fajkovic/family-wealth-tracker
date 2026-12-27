<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Plus } from '@lucide/vue'
import Button from 'primevue/button'
import Skeleton from 'primevue/skeleton'
import { updatePocket } from '../../api/client'
import { useActionDialog } from '../../composables/useActionDialog'
import { refreshBudget, useMonthPlan } from '../../composables/useBudgetMonth'
import { pocketColors } from '../../design/planColors'
import { tr } from '../../i18n'
import type { Pocket } from '../../types/budget'
import { currentMonth } from '../../utils/budget'
import { focusMonth } from '../../utils/budgetInput'
import PocketRow from '../budget/PocketRow.vue'

const props = defineProps<{ pockets?: Pocket[] }>()
const { show } = useActionDialog()
const month = ref(currentMonth())
const { plan, error } = useMonthPlan(month)
const rows = computed(() => [...plan.value?.pockets ?? []].sort((a, b) => b.balance_cents - a.balance_cents))
const color = computed(() => pocketColors(rows.value))
const archived = computed(() => props.pockets?.filter(pocket => pocket.archived) ?? [])
const problem = ref('')

watch(plan, (next, before) => {
  if (before && before.pockets.length !== next?.pockets.length && document.activeElement === document.body) focusMonth()
}, { flush: 'post' })

function openCreate() {
  show({ kind: 'budget', month: month.value, form: 'pocket' })
}
async function restore(id: string) {
  problem.value = ''
  try {
    await updatePocket(id, { archived: false })
    await refreshBudget()
  } catch (cause) {
    problem.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}

defineExpose({ openCreate })
</script>

<template>
  <div class="pockets-pane">
    <p v-if="error || problem" role="alert" class="plan-error">{{ error || problem }} <Button v-if="error" :label="$t('retry')" text @click="refreshBudget" /></p>
    <Skeleton v-if="!plan && !error" height="8rem" border-radius="8px" />
    <section v-else-if="plan && !rows.length" class="wt-card wt-empty">
      <h2 class="wt-empty-title">{{ $t('noPocketsYet') }}</h2>
      <p>{{ $t('pocketExplanation') }}</p>
      <Button @click="openCreate"><Plus aria-hidden="true" />{{ $t('newPocket') }}</Button>
    </section>
    <ul v-else-if="plan" class="wt-card pocket-list" :aria-label="$t('pockets')">
      <PocketRow v-for="row in rows" :key="row.id" :row="row" :month="plan.month" :color="color(row)" />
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
</template>

<style scoped>
.pockets-pane { display: grid; align-content: start; gap: var(--panel-gap); }
.pockets-pane ul { list-style: none; margin: 0; }
.pocket-list { padding: .35rem var(--panel-pad); }
.archived-pockets { padding-inline: .3rem; color: var(--wt-text-muted); font-size: .88rem; }
.archived-pockets summary { width: fit-content; padding-block: .5rem; font-weight: 600; cursor: pointer; }
.archived-pockets li { display: flex; align-items: center; gap: .5rem; }
@media (max-width: 767px) { .pocket-list { padding-inline: .9rem; } }
</style>
