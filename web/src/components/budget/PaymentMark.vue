<script setup lang="ts">
import { Landmark, Send } from '@lucide/vue'
import type { Payment } from '../../types/budget'
import { paymentLabels } from '../../utils/budget'

defineProps<{ payment?: Payment; worded?: boolean }>()
const icons = { 'direct-debit': Landmark, manual: Send }
</script>

<template>
  <span v-if="payment" class="payment-mark" :title="worded ? undefined : $t(paymentLabels[payment])">
    <component :is="icons[payment]" aria-hidden="true" />
    <span :class="{ 'sr-only': !worded }">{{ $t(paymentLabels[payment]) }}</span>
  </span>
</template>

<style scoped>
.payment-mark svg { display: inline; width: 1.1em; height: 1.1em; margin-right: .25em; vertical-align: -.2em; color: var(--wt-text); }
</style>
