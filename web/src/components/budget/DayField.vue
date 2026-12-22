<script setup lang="ts">
const model = defineModel<string>({ required: true })
</script>

<template>
  <label>{{ $t('dayOptional') }}
    <input v-model="model" inputmode="numeric" autocomplete="off" maxlength="2" placeholder="1–31" pattern="0?[1-9]|[12][0-9]|3[01]" :title="$t('dayHint')">
  </label>
</template>
