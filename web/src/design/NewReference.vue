<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Plus } from '@lucide/vue'
import Button from 'primevue/button'
import { createCategory, createPerson } from '../api/client'
import { useDataRefresh } from '../composables/useDataRefresh'
import type { Category, IconId } from '../types'
import IconField from '../components/ui/IconField.vue'

const props = defineProps<{ kind?: Category['type']; colors?: string[] }>()
const emit = defineEmits<{ created: [id: string]; editing: [value: boolean] }>()
const { notifyReferenceDataChanged } = useDataRefresh()
const title = props.kind ? 'category' : 'person'
const field = ref<HTMLInputElement>()
const adding = ref(false)
const name = ref('')
const icon = ref<IconId>()
const error = ref('')
const saving = ref(false)
async function open(value: boolean) {
  adding.value = value
  error.value = ''
  name.value = ''
  icon.value = undefined
  emit('editing', value)
  if (value) {
    await nextTick()
    field.value?.focus()
  }
}
const palette = ['#089981', '#7583df', '#ed7e5d', '#4291ed', '#e3b036', '#c772bd', '#43b49b', '#a16add']
const color = computed(() => palette.find(c => !props.colors?.includes(c)) ?? palette[(props.colors?.length ?? 0) % palette.length])

async function submit() {
  const clean = name.value.trim()
  if (!clean || saving.value) return
  saving.value = true
  try {
    const record = props.kind
      ? await createCategory({ name: clean, color: color.value, icon: icon.value, type: props.kind, projected_yearly_growth: 0 })
      : await createPerson({ name: clean })
    notifyReferenceDataChanged()
    emit('created', record.id)
    void open(false)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not add this ' + title
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button v-if="!adding" type="button" class="inline-new" @click="open(true)"><Plus />New {{ title }}</button>
  <form v-else class="inline-create" @submit.prevent="submit" @keydown.esc.stop.prevent="!saving && open(false)">
    <div class="inline-name">
      <IconField v-if="kind" v-model="icon" kind="category" :name="name" household compact :disabled="saving"
        :section="kind === 'cash-inflow' ? 'income' : kind" :color="color" />
      <input ref="field" v-model="name" class="wt-field" type="text" :placeholder="'New ' + title + ' name'" :aria-label="'New ' + title + ' name'" required />
    </div>
    <Button label="Cancel" severity="secondary" text type="button" size="small" :disabled="saving" @click="open(false)" />
    <Button :aria-label="'Create ' + title" label="Create" type="submit" size="small" :loading="saving" :disabled="!name.trim()" />
    <p v-if="error" role="alert">{{ error }}</p>
  </form>
</template>
