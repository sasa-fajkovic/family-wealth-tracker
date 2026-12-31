<script setup lang="ts" generic="T extends string | number | null">
import { computed, inject, ref, useId } from 'vue'
import Select from 'primevue/select'
import type { Look } from '../../design/itemLook'
import { searchable } from '../../utils/searchable'
import ChosenItem from './ChosenItem.vue'
import ItemOption from './ItemOption.vue'

const props = defineProps<{
  label: string
  options: { label: string; value: T; disabled?: boolean; group?: string; look?: Look; name?: string; amount?: string }[]
  placeholder?: string
  required?: boolean
  disabled?: boolean
}>()
const model = defineModel<T>({ required: true })
const locked = inject('choicesLocked', ref(false))
const made = inject('choiceMade', () => {})
const id = useId()
const invalid = ref(false)
const selected = computed(() => props.options.find(option => option.value === model.value))
const groups = computed(() => [...new Set(props.options.flatMap(({ group }) => group ?? []))]
  .map(label => ({ label, options: props.options.filter(({ group }) => group === label) })))
const missing = computed(() => props.required && (!selected.value || selected.value.disabled))

function choose(value: T) {
  model.value = value
  made()
}
function showError(event: Event) {
  invalid.value = true
  const input = event.target as HTMLInputElement
  if (input.form?.querySelector(':invalid:not(fieldset)') === input) document.getElementById(id)?.focus()
}
</script>

<template>
  <div class="wt-choice">
    <span :id="id + '-label'">{{ label }}</span>
    <Select :model-value="selected" @update:model-value="choose($event.value)" :input-id="id" :aria-labelledby="id + '-label'" :options="groups.length ? groups : options" option-label="label" data-key="value"
      :option-group-label="groups.length ? 'label' : undefined" option-group-children="options"
      option-disabled="disabled" scroll-height="var(--list-height)" overlay-class="choice-list" v-bind="searchable(options)" :disabled="disabled || locked" :placeholder="placeholder" fluid
      :invalid="invalid && missing" :pt="{ label: { 'aria-required': required } }">
      <template v-if="selected?.look" #value>
        <ChosenItem :name="selected.label" :look="selected.look" />
      </template>
      <template #option="{ option }">
        <slot name="option" :option="option">
          <ItemOption v-if="option.look" :name="option.name ?? option.label" :look="option.look" :amount="option.amount" />
          <template v-else>{{ option.label }}</template>
        </slot>
      </template>
    </Select>
    <input v-if="missing" class="wt-validation" tabindex="-1" aria-hidden="true" required :disabled="disabled || locked"
      @invalid.prevent="showError">
    <span v-if="invalid && missing" role="alert" class="text-sm text-red-700 dark:text-red-300">{{ $t('chooseAnOption') }}</span>
    <slot />
  </div>
</template>
