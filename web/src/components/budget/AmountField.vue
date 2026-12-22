<script setup lang="ts">
import { tr } from '../../i18n'
import { typedCents } from '../../utils/budgetAmounts'

defineProps<{ label: string; autofocus?: boolean; optional?: boolean }>()
const model = defineModel<string>({ required: true })

function check(event: Event) {
  const input = event.target as HTMLInputElement
  input.setCustomValidity(input.value.trim() && typedCents(input.value) === undefined ? tr('invalidMoney') : '')
}
</script>

<template>
  <label>{{ label }}
    <input v-model="model" inputmode="decimal" autocomplete="off" placeholder="0,00" :required="!optional" :autofocus="autofocus"
      @input="check">
  </label>
</template>
