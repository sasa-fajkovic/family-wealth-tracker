<script setup lang="ts">
defineProps<{ options: { id: string; name: string }[]; chosen: string }>()
</script>

<template>
  <span class="chosen-name"><span v-for="option in options" :key="option.id" :class="{ chosen: option.id === chosen }">{{ option.name }}</span></span>
</template>

<style scoped>
.chosen-name { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
.chosen-name > span { grid-area: 1 / 1; overflow: hidden; text-overflow: ellipsis; }
.chosen-name > :not(.chosen) { visibility: hidden; }
</style>
