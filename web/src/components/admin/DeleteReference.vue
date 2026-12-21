<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import { ApiError, deleteCategory, deletePerson } from '../../api/client'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { inventoryKey } from '../../design/inventory'
import NewReference from '../../design/NewReference.vue'
import type { Category, Person } from '../../types'

const props = defineProps<{ target: Category | Person }>()
const emit = defineEmits<{ close: [] }>()
const inventory = inject(inventoryKey)!
const confirmDanger = useDangerConfirm()
const { notifyReferenceDataChanged } = useDataRefresh()
const { id, name } = props.target
const kind = 'type' in props.target ? props.target.type : undefined
const noun = kind ? 'category' : 'person'
const linked = computed(() => inventory.items.value.filter(item => (kind ? item.category_id : item.person_id) === id))
const options = computed(() => kind
  ? inventory.categories.value.filter(item => item.id !== id && item.type === kind)
  : inventory.people.value.filter(item => item.id !== id))
const selected = ref<string>()
const destination = computed(() => options.value.find(item => item.id === selected.value))
const creating = ref(false)
const saving = ref(false)
const error = ref('')
const ready = computed(() => !saving.value && !creating.value && !inventory.reading.value && (!linked.value.length || !!destination.value))

async function remove() {
  if (!ready.value) return
  const to = linked.value.length ? destination.value : undefined
  const count = linked.value.length
  const move = to ? ` Move ${count === 1 ? '1 item' : count + ' items'} to “${to.name}” and keep all recorded entries.` : ''
  if (!await confirmDanger({
    title: `Delete “${name}”?`,
    message: `This will permanently delete the ${noun}.${move} You can’t undo this.`,
    action: to ? 'Delete & reassign' : 'Delete permanently',
  })) return
  if (!ready.value || linked.value.length !== count || (to && destination.value?.id !== to.id)) {
    error.value = 'The linked items changed. Review them again.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const result = kind ? await deleteCategory(id, count, to?.id) : await deletePerson(id, count, to?.id)
    if (!result.ok) {
      error.value = 'The linked items changed. Review them again.'
      inventory.refresh()
      return
    }
    notifyReferenceDataChanged()
    emit('close')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : `Could not delete this ${noun}.`
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog visible modal :header="'Delete “' + name + '”?'" :draggable="false" :closable="!saving" :close-on-escape="!saving"
    :style="{ width: 'min(30rem, calc(100vw - 2rem))' }" @update:visible="emit('close')">
    <div class="grid gap-3 text-sm">
      <template v-if="linked.length">
        <p>Choose another {{ noun }} for {{ linked.length === 1 ? 'this item' : 'these ' + linked.length + ' items' }}. Their history will stay intact.</p>
        <ul class="max-h-32 overflow-y-auto list-disc pl-5">
          <li v-for="item of linked" :key="item.id">{{ item.name }}</li>
        </ul>
        <Select v-model="selected" :options="options" option-label="name" option-value="id" class="w-full"
          :aria-label="'Move to ' + noun" :placeholder="'Choose a ' + noun" :disabled="saving || creating" />
        <NewReference :kind="kind" :colors="inventory.categories.value.map(c => c.color)" @created="selected = $event" @editing="creating = $event" />
      </template>
      <p v-else>This {{ noun }} has no linked items. Continue to review the deletion.</p>
      <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
    </div>
    <template #footer>
      <Button label="Cancel" severity="secondary" outlined autofocus :disabled="saving" @click="emit('close')" />
      <Button label="Continue" :disabled="!ready" :loading="saving" @click="remove" />
    </template>
  </Dialog>
</template>
