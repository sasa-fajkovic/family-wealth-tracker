<script setup lang="ts">
import { Banknote, CircleEuro, PiggyBank, ReceiptText } from '@lucide/vue'
defineProps<{ index: number; warning?: boolean }>()
const icons = [Banknote, ReceiptText, PiggyBank, CircleEuro]
const colors = ['in', 'out', 'fund', 'rest']
</script>

<template>
  <component :is="icons[index]" class="plan-icon" aria-hidden="true"
    :style="{ '--tone': warning ? 'var(--wt-danger)' : 'var(--chart-' + colors[index] + ')' }" />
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
