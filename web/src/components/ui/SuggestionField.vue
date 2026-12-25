<script setup lang="ts">
import { inject, ref, useId } from 'vue'
import AutoComplete, { type AutoCompleteCompleteEvent } from 'primevue/autocomplete'

const props = defineProps<{
  label: string
  options: string[]
  placeholder?: string
  pattern?: string
  required?: boolean
  readonly?: boolean
}>()
const model = defineModel<string>({ required: true })
const locked = inject('choicesLocked', ref(false))
const suggestions = ref<string[]>([])
const field = ref<InstanceType<typeof AutoComplete> & { search: (event: Event, query: string, source: string) => void }>()
const id = useId()

function suggest({ originalEvent, query }: AutoCompleteCompleteEvent) {
  const search = originalEvent.type === 'input' ? query.trim().toLowerCase() : ''
  suggestions.value = props.options.filter(name => name.toLowerCase().includes(search))
}
const isOpen = (event: Event) => suggestions.value.length > 0 && (event.target as HTMLElement).ariaExpanded === 'true'
function closeList(event: KeyboardEvent) {
  if (isOpen(event)) event.stopPropagation()
}
function openList(event: KeyboardEvent) {
  if (!isOpen(event) && props.options.length) field.value?.search(event, '', 'dropdown')
}
</script>

<template>
  <div class="wt-choice" @keydown.esc="closeList" @keydown.down="openList">
    <label :for="id">{{ label }}</label>
    <input v-if="readonly" :id="id" :value="model" readonly>
    <AutoComplete v-else ref="field" v-model="model" :input-id="id" fluid complete-on-focus :disabled="locked"
      :dropdown="options.length > 0" :suggestions="suggestions" :delay="0" scroll-height="24rem" :show-empty-message="false"
      :pt="{ pcInputText: { root: { required, pattern } }, dropdown: { tabindex: -1, 'aria-label': label === $t('category') ? $t('showAllCategories') : $t('showOptionsFor') + ' ' + label } }"
      :placeholder="placeholder" @complete="suggest">
      <template v-if="$slots.option" #option="{ option }"><slot name="option" :option="option" /></template>
    </AutoComplete>
  </div>
</template>
