<script setup lang="ts">
import ActionLink from '../ui/ActionLink.vue'
import { Banknote, CalendarPlus2, Copy } from '@lucide/vue'
import { formatMonth } from '../../utils/format'

defineProps<{ month: string; previous?: string; disabled?: boolean; calendar?: boolean }>()
defineEmits<{ copy: [month: string] }>()
</script>

<template>
  <section class="start-budget wt-card" :aria-label="$t('startThisMonthSBudget')">
    <span class="start-icon"><CalendarPlus2 :size="24" aria-hidden="true" /></span>
    <div>
      <h2>{{ $t('planForMonthTitle', { month: formatMonth(month) }) }}</h2>
      <p v-if="previous">{{ $t('chooseWhatToCarryOver') }}{{ calendar ? ' ' + $t('orPickADayToAddAPayment') : ' ' + $t('orStartFreshBelow') }}.</p>
      <p v-else-if="calendar">{{ $t('pickADayToAddAPayment') }}</p>
      <p v-else>{{ $t('setYourUsualIncomeOnceInHouseholdThen') }}</p>
    </div>
    <button v-if="previous" type="button" class="start-copy" :disabled="disabled" @click="$emit('copy', previous)">
      <Copy :size="16" aria-hidden="true" /> {{ $t('copyFrom') }} {{ formatMonth(previous, 'short') }}
    </button>
    <ActionLink v-else-if="!calendar && !disabled" class="start-copy" :to="{ path: '/admin', query: { view: 'income', month, add: '1' } }">
      <Banknote :size="17" aria-hidden="true" /> {{ $t('setUpMonthlyIncome') }}
    </ActionLink>
  </section>
</template>

<style scoped>
.start-budget {
  display: grid;
  align-items: center;
  grid-template-columns: auto 1fr auto;
  gap: .75rem 1rem;
  padding: clamp(.85rem, 1.3vw, 1.2rem);
  background: linear-gradient(110deg, var(--wt-surface), color-mix(in srgb, var(--wt-accent) 9%, var(--wt-surface)));
  border-color: color-mix(in srgb, var(--wt-accent) 18%, var(--wt-surface));
  margin-bottom: var(--budget-gap);
}
.start-icon { display: grid; place-items: center; border-radius: .9rem; width: 3rem; height: 3rem; color: var(--wt-accent); background: var(--wt-selected); }
.start-budget h2 { font-size: 1.13rem; font-weight: 650; letter-spacing: -.025em; }
.start-budget p { font-size: .85rem; line-height: 1.45; color: var(--wt-text-muted); margin: .15rem 0 0; }
.start-copy { background: var(--wt-action); color: var(--wt-on-action); display: inline-flex; gap: .5rem; align-items: center; justify-content: center; min-height: 2.65rem; padding-inline: 1rem; border-radius: var(--wt-radius); font-weight: 600; font-size: .875rem; }
.start-copy:is(:enabled, a):hover { background: color-mix(in srgb, var(--wt-action) 88%, black); }
.start-copy:disabled { opacity: .55; }
@media (max-width: 720px) {
  .start-budget { grid-template-columns: auto 1fr; gap: .7rem; }
  .start-icon { width: 2.6rem; height: 2.6rem; }
  .start-copy { grid-column: 1/-1; min-height: 44px; }
}
</style>
