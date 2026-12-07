<script setup lang="ts">
import InputNumber from 'primevue/inputnumber'
const amount = defineModel<number>({ required: true })
defineProps<{ label: string; id: string }>()
</script>
<template>
  <label :for="id" class="plan-field">{{ label }}
    <InputNumber :input-id="id" :model-value="amount / 100" mode="currency" currency="EUR" locale="de-DE" :min="0" :max-fraction-digits="2" fluid @update:model-value="v => amount = Math.round((v ?? 0) * 100)" />
  </label>
</template>
