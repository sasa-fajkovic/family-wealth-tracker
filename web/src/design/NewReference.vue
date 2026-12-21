<script setup lang="ts">
import { tr } from '../i18n'
import { computed, nextTick, ref } from 'vue'
import { itemRole } from '../../../server/src/shared/itemRoles'
import { Plus } from '@lucide/vue'
import Button from 'primevue/button'
import { createCategory } from '../api/client'
import { useDataRefresh } from '../composables/useDataRefresh'
import type { Category, IconId } from '../types'
import { categoryNames } from '../components/admin/householdCategories'
import IconField from '../components/ui/IconField.vue'

const props = defineProps<{ kind: Category['type']; colors?: string[] }>()
const emit = defineEmits<{ created: [id: string]; editing: [value: boolean] }>()
const { notifyReferenceDataChanged } = useDataRefresh()
const title = 'category'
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
    const record = await createCategory({ item_role: itemRole({name: clean, type: props.kind}), name: clean, color: color.value, icon: icon.value, type: props.kind, projected_yearly_growth: 0 })
    notifyReferenceDataChanged()
    emit('created', record.id)
    void open(false)
  } catch (e) {
    error.value = e instanceof Error ? e.message : tr('couldNotAddThis') + ' ' + title
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button v-if="!adding" type="button" class="inline-new" @click="open(true)"><Plus />{{ $t('new') }} {{ title }}</button>
  <form v-else class="inline-create" @submit.prevent="submit" @keydown.esc.stop.prevent="!saving && open(false)">
    <span class="col-span-full text-xs">{{ $t('newCategoryUnder') }} {{ categoryNames[kind] }}</span>
    <div class="inline-name">
      <IconField v-model="icon" kind="category" :name="name" household compact :disabled="saving"
        :section="kind === 'cash-inflow' ? 'income' : kind === 'expense' ? 'costs' : kind" :color="color" />
      <input ref="field" v-model="name" class="wt-field" type="text" :placeholder="$t('new') + ' ' + title + ' name'" :aria-label="$t('new') + ' ' + title + ' name'" required />
    </div>
    <Button :label="$t('cancel')" severity="secondary" text type="button" size="small" :disabled="saving" @click="open(false)" />
    <Button :aria-label="$t('create') + ' ' + title" :label="$t('create')" type="submit" size="small" :loading="saving" :disabled="!name.trim()" />
    <p v-if="error" role="alert">{{ error }}</p>
  </form>
</template>
