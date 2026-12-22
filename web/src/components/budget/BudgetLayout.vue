<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import type { BudgetTarget } from '../../types/budget'
import MonthPicker from '../ui/MonthPicker.vue'
import PageShell from '../ui/PageShell.vue'
import SectionTabs from '../ui/SectionTabs.vue'
import { shiftMonth } from '../../utils/budget'
import { formatMonth, monthLabel } from '../../utils/format'

const props = defineProps<{ month: string; switching: boolean; canAdd: boolean }>()
defineEmits<{ select: [month: string]; open: [target: BudgetTarget, event: Event] }>()

const months = computed(() => Array.from({ length: 7 }, (_, index) =>
  shiftMonth(props.month, index - 3)
))
</script>

<template>
  <PageShell class="budget-page">
    <header class="budget-toolbar">
      <h1 class="wt-page-title">{{ $t('budget') }}</h1>
      <SectionTabs />
      <div class="budget-tools" :inert="switching">
        <slot name="month-actions" />
        <Button class="actions" icon="pi pi-plus" :label="$t('oneOffItem')" severity="secondary" data-budget-opener="new-one-off"
          :disabled="!canAdd" @click="$emit('open', { kind: 'new-one-off', month }, $event)" />
      </div>
      <MonthPicker :month="month" :label="$t('budgetMonth')" @select="$emit('select', $event)" />
    </header>
    <nav v-active-scroll class="months rolling" :aria-label="$t('budgetMonths')">
      <button v-for="period in months" :key="period" :aria-pressed="period === month" :aria-current="period === month ? 'date' : undefined"
        :aria-label="formatMonth(period)" :disabled="(period < '1900-01' || period > '2100-12')"
        @click="$emit('select', period)">
        {{ monthLabel(Number(period.slice(5))) }}<span>{{ period.slice(0, 4) }}</span>
      </button>
    </nav>
    <div class="month-body" :inert="switching" :aria-busy="switching">
      <slot />
    </div>
    <p v-if="switching" class="month-wait" role="status">{{ $t('loading') }} {{ formatMonth(month) }}…</p>
  </PageShell>
</template>

<style scoped>
.month-body[inert] { opacity: .25; animation: dim-budget .1s .14s backwards; }
.month-wait { position: fixed; z-index: 3; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: .6rem 1rem; background: var(--wt-surface); border: 1px solid var(--wt-surface-border); border-radius: var(--wt-radius); animation: show-wait .1s .14s backwards; }
@keyframes dim-budget { from { opacity: 1; } }
@keyframes show-wait { from { opacity: 0; } }
.budget-page { min-height: 0; --budget-gap: clamp(.5rem, 1.5svh, 1rem); }
.budget-toolbar {
  container-type: inline-size;
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  grid-template-areas: "title tabs actions picker";
  align-items: center;
  gap: .5rem 1rem;
}
.wt-page-title { grid-area: title; }
.wt-section-tabs { grid-area: tabs; justify-self: start; margin: 0; }
.wt-month-picker { grid-area: picker; justify-self: end; }
.budget-tools { grid-area: actions; justify-self: end; display: flex; gap: .45rem; }
.actions { grid-area: actions; justify-self: end; }
@container (max-width: 72rem) {
  .budget-tools:has(.plan-month-buttons) { display: contents; }
}
.months { display: grid; grid-template-columns: repeat(12, 1fr); margin-block: var(--budget-gap); gap: .15rem; }
.months button { color: var(--wt-text-muted); border-radius: 4px; font-size: .875rem; font-weight: 500; min-height: 2rem; }
.months button:hover:not([aria-current]) { background: var(--wt-hover); }
.months [aria-current=date] { color: var(--wt-on-action); background: var(--wt-action); }
@media (min-width: 768px) {
  .budget-page :deep(.wt-page-inner) { padding-bottom: var(--budget-gap); }
}
@media (min-width: 768px) and (max-height: 660px) {
  .budget-page { --budget-gap: .375rem; }
}
@media (max-width: 879px) {
  .budget-toolbar { grid-template-columns: auto 1fr auto; grid-template-areas: "title picker picker" "tabs tabs actions"; column-gap: .5rem; }
}
@media (max-width: 767px) {
  .months { grid-template-columns: repeat(6, 1fr); }
  .months button { min-height: 44px; }
}
@media (max-width: 479px) {
  .budget-toolbar { grid-template-columns: auto 1fr; grid-template-areas: "title title" "picker picker" "tabs actions"; }
  .wt-month-picker { justify-self: start; }
}
</style>
