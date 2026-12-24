<script setup lang="ts">
import { computed } from 'vue'
import type { Amount } from '../projections/model'
import { signedWhole } from '../../utils/formatters'

const props = defineProps<{ value: Amount; debt?: boolean }>()
const tone = computed(() => !props.value ? '' : (props.value > 0) === !props.debt ? 'up' : 'down')
</script>

<template><b class="change" :class="tone">{{ signedWhole(value) }}</b></template>

<style scoped>
.change { font-weight: 640; font-variant-numeric: tabular-nums; white-space: nowrap; }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
</style>
