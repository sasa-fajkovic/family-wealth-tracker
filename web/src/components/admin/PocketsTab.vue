<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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
import { formatMonth } from '../../utils/format'
import { isPocketOpen } from '../../utils/household'
import Glyph from '../../design/Glyph.vue'
import PocketRow from '../budget/PocketRow.vue'

const props = defineProps<{ pockets?: Pocket[] }>()
const { show } = useActionDialog()
const month = ref(currentMonth())
const { plan, error } = useMonthPlan(month)
const rows = computed(() => [...plan.value?.pockets ?? []].sort((a, b) => b.balance_cents - a.balance_cents))
const color = computed(() => pocketColors(rows.value))
const others = computed(() => (props.pockets ?? []).filter(pocket => !isPocketOpen(pocket, month.value)).map(({ id, name, open_from, closed_at }) => {
  const closed = !!closed_at && closed_at < month.value
  return { id, name, closed, when: tr(closed ? 'pocketClosed' : 'opens') + ' ' + formatMonth(closed ? closed_at : open_from, 'short'), to: { path: '/pocket', query: { month: closed ? closed_at : open_from, item: id } } }
}))
const problem = ref('')

watch(plan, (next, before) => {
  if (before && before.pockets.length !== next?.pockets.length && document.activeElement === document.body) focusMonth()
}, { flush: 'post' })

function openCreate() {
  show({ kind: 'budget', month: month.value, form: 'pocket' })
}
async function openAgain(id: string) {
  problem.value = ''
  try {
    await updatePocket(id, { closed_at: null })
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
    <div v-else-if="plan && !rows.length" class="wt-card inventory-empty">
      <Glyph type="pocket" name="" />
      <h2>{{ $t('firstPocket') }}</h2>
      <Button :label="$t('addPocket')" icon="pi pi-plus" @click="openCreate" />
    </div>
    <ul v-else-if="plan" class="wt-card pocket-list" :aria-label="$t('pockets')">
      <PocketRow v-for="row in rows" :key="row.id" :row="row" :month="plan.month" :color="color(row)" />
    </ul>
    <details v-if="others.length" class="other-pockets">
      <summary>{{ $t('pocketsNotOpenNow', { count: others.length }) }}</summary>
      <ul>
        <li v-for="pocket in others" :key="pocket.id">
          <RouterLink :to="pocket.to"><b>{{ pocket.name }}</b><small>{{ pocket.when }}</small></RouterLink>
          <Button v-if="pocket.closed" :label="$t('openAgain')" :aria-label="$t('openAgainName', { name: pocket.name })" text @click="openAgain(pocket.id)" />
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.pockets-pane { display: grid; align-content: start; gap: var(--panel-gap); }
.pockets-pane ul { list-style: none; margin: 0; }
.pocket-list { padding: .35rem var(--panel-pad); }
.other-pockets { padding-inline: .3rem; color: var(--wt-text-muted); font-size: .88rem; }
.other-pockets summary { width: fit-content; padding-block: .5rem; font-weight: 600; cursor: pointer; }
.other-pockets li { display: flex; align-items: center; gap: .5rem; min-height: 2.75rem; }
.other-pockets a { display: grid; padding-block: .3rem; line-height: 1.3; }
.other-pockets b { color: var(--wt-text-primary); font-weight: 600; overflow-wrap: anywhere; }
.other-pockets a:hover b { color: var(--wt-accent); }
@media (max-width: 767px) { .pocket-list { padding-inline: .9rem; } }
</style>
