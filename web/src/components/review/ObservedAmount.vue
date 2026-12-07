<script setup lang="ts">
import { budgetMoney } from '../../utils/budget'

defineProps<{ cents: number | null }>()
</script>

<template>
  <template v-if="cents === null"><span aria-hidden="true">—</span><span class="sr-only">Not recorded</span></template>
  <template v-else>{{ budgetMoney(cents) }}</template>
</template>
