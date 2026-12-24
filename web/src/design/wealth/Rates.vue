<script setup lang="ts">
import Assumptions from '../projections/Assumptions.vue'
import type { ProjectionComparison, ProjectionsResponse } from '../../types'
import '../projections/forecast.css'

defineProps<{ data: ProjectionsResponse; categories: ProjectionComparison['categories']; assets: ProjectionComparison['assets']; hidden?: Set<string>; multiplier: number }>()
const none = new Set<string>()
</script>

<template>
  <Assumptions :data="data" :categories="categories" :assets="assets" :hidden="hidden ?? none" :multiplier="multiplier" />
  <RouterLink class="wt-link-button wt-link-button-secondary wealth-rates" to="/admin?view=categories">{{ $t('manageRates') }}</RouterLink>
</template>

<style scoped>
.wealth-rates { justify-self: start; }
</style>
