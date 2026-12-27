<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { ApiError, updatePerson } from '../../api/client'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { tr } from '../../i18n'
import type { Person } from '../../types'

const props = defineProps<{ person: Person }>()
const { notifyReferenceDataChanged } = useDataRefresh()
const [field, title] = [ref<HTMLInputElement>(), ref<HTMLButtonElement>()]
const typed = ref<string>()
const saving = ref(false)
const problem = ref('')

async function edit() {
  typed.value ??= props.person.name
  await nextTick()
  field.value?.select()
}
async function close(refocus: boolean) {
  typed.value = undefined
  problem.value = ''
  await nextTick()
  if (refocus) title.value?.focus()
}
async function save(refocus: boolean) {
  if (saving.value || typed.value === undefined) return
  const name = typed.value.trim()
  if (!name || name === props.person.name) return close(refocus)
  saving.value = true
  problem.value = ''
  try {
    await updatePerson(props.person.id, { name })
    notifyReferenceDataChanged()
    await close(refocus)
  } catch (cause) {
    problem.value = cause instanceof ApiError ? cause.message : tr('unexpectedError')
  } finally {
    saving.value = false
  }
}
defineExpose({ edit })
</script>

<template>
  <h2 v-if="typed === undefined"><button ref="title" type="button" class="person-name" @click="edit">{{ person.name }}</button></h2>
  <template v-else>
    <input ref="field" v-model="typed" class="wt-field person-field" maxlength="240" autocomplete="off" :aria-label="$t('name')" :aria-invalid="!!problem" :readonly="saving"
      @keydown.enter.prevent="!$event.isComposing && save(true)" @keydown.esc.stop.prevent="!$event.isComposing && close(true)" @blur="save(false)">
    <p v-if="problem" role="alert" class="person-problem">{{ problem }}</p>
  </template>
</template>

<style scoped>
.person-name { font: inherit; letter-spacing: inherit; text-align: left; overflow-wrap: anywhere; border-radius: .4rem; cursor: text; }
.person-name:hover { color: var(--wt-accent); }
.person-field { width: 100%; height: 2.4rem; padding-inline: .6rem; font-size: 1.05rem; font-weight: 600; }
.member-card .person-problem { color: var(--wt-danger); }
</style>
