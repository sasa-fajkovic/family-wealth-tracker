<script setup lang="ts">
import { computed } from 'vue'
import { UsersRound } from '@lucide/vue'
import Select from 'primevue/select'
import { tr } from '../../i18n'
import type { Person } from '../../types'

const props = defineProps<{ people: Pick<Person, 'id' | 'name'>[] }>()
const person = defineModel<string | null>({ required: true })
const everyone = '*'
const options = computed(() => [{ id: everyone, name: tr('everyone') }, ...props.people])
</script>

<template>
  <Select v-if="people.length" :model-value="person ?? everyone" :options="options" option-label="name" option-value="id" :aria-label="$t('filterByPerson')" @update:model-value="person = $event === everyone ? null : $event">
    <template #value><UsersRound /><span>{{ people.find(one => one.id === person)?.name ?? $t('everyone') }}</span></template>
  </Select>
</template>
