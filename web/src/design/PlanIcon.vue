<script setup lang="ts">
import { Banknote, CircleEuro, PiggyBank, ReceiptText, TrendingUp } from '@lucide/vue'
import type { PlanPart } from './plan'

defineProps<{ part: PlanPart | 'left' }>()
const icons = { income: Banknote, costs: ReceiptText, pockets: PiggyBank, wealth: TrendingUp, left: CircleEuro }
const colors = { income: 'in', costs: 'out', pockets: 'fund', wealth: 'blue', left: 'rest' }
</script>

<template>
  <component :is="icons[part]" class="plan-icon" aria-hidden="true" :style="{ '--tone': 'var(--chart-' + colors[part] + ')' }" />
</template>

<style>
html[data-design=willow] .plan-icon {
  width: 1.18rem;
  height: 1.18rem;
  flex: none;
  color: color-mix(in srgb, var(--tone) 75%, var(--wt-text));
  stroke-width: 2;
}
</style>
