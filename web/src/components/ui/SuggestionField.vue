<script setup lang="ts">
import { inject, ref, useId } from 'vue'
import AutoComplete, { type AutoCompleteCompleteEvent } from 'primevue/autocomplete'

const props = defineProps<{
  label: string
  options?: string[]
  placeholder?: string
  pattern?: string
  required?: boolean
  readonly?: boolean
}>()
const model = defineModel<string>({ required: true })
const categories = inject('reviewCategories', ref<string[]>([]))
const locked = inject('choicesLocked', ref(false))
const suggestions = ref<string[]>([])
const id = useId()

function suggest({ originalEvent, query }: AutoCompleteCompleteEvent) {
  const search = originalEvent.type === 'input' ? query.trim().toLowerCase() : ''
  suggestions.value = (props.options ?? categories.value).filter(name => name.toLowerCase().includes(search))
}
</script>

<template>
  <div class="wt-choice">
    <label :for="id">{{ label }}</label>
    <input v-if="readonly" :id="id" :value="model" readonly>
    <AutoComplete v-else v-model="model" :input-id="id" fluid complete-on-focus :disabled="locked"
      :dropdown="(options ?? categories).length > 0" :suggestions="suggestions" :delay="0" :show-empty-message="false"
      :pt="{ pcInputText: { root: { required, pattern } }, dropdown: { 'aria-label': label === 'Category' ? 'Show all categories' : 'Show options for ' + label } }"
      :placeholder="placeholder" @complete="suggest" />
  </div>
</template>
