<script setup lang="ts">
import { ref, watch } from 'vue'
import { tr } from '../../i18n'
import { typedCents } from '../../utils/budgetAmounts'

defineProps<{ label: string; autofocus?: boolean; optional?: boolean }>()
const model = defineModel<string>({ required: true })

const field = ref<HTMLInputElement>()

function check() {
  const input = field.value!
  input.setCustomValidity(input.value.trim() && typedCents(input.value) === undefined ? tr('invalidMoney') : '')
}
watch(model, check, { flush: 'post' })
</script>

<template>
  <label>{{ label }}
    <input ref="field" v-model="model" inputmode="decimal" autocomplete="off" placeholder="0,00" :required="!optional" :autofocus="autofocus"
      @input="check">
  </label>
</template>
