<script setup lang="ts">
import { tr } from '../../i18n'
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
const noun = kind ? tr('categoryNoun') : tr('personNoun')
const linked = computed(() => kind === 'expense' ? inventory.expenses.value.filter(item => item.category_id === id)
  : inventory.items.value.filter(item => (kind ? item.category_id : item.person_id) === id))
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
  const move = to ? ' ' + tr(count === 1 ? 'moveReference' : 'moveReferences', { count, name: to.name }) : ''
  if (!await confirmDanger({
    title: tr('deleteNamed', { name }),
    message: tr('deleteReferenceMessage', { noun, move }),
    action: to ? tr('deleteReassign') : tr('deletePermanently'),
  })) return
  if (!ready.value || linked.value.length !== count || (to && destination.value?.id !== to.id)) {
    error.value = tr('theLinkedItemsChangedReviewThemAgain')
    return
  }
  saving.value = true
  error.value = ''
  try {
    const result = kind ? await deleteCategory(id, count, to?.id) : await deletePerson(id, count, to?.id)
    if (!result.ok) {
      error.value = tr('theLinkedItemsChangedReviewThemAgain')
      inventory.refresh()
      return
    }
    notifyReferenceDataChanged()
    emit('close')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : tr('cannotDeleteReference', { noun })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog visible modal :header="$t('delete') + name + '”?'" :draggable="false" :closable="!saving" :close-on-escape="!saving"
    :style="{ width: 'min(30rem, calc(100vw - 2rem))' }" @update:visible="emit('close')">
    <div class="grid gap-3 text-sm">
      <template v-if="linked.length">
        <p>{{ $t('chooseAnother') }} {{ noun }} {{ $t('for') }} {{ linked.length === 1 ? $t('thisItem') : $t('theseItems', { count: linked.length }) }}. Their history will stay intact.</p>
        <ul class="max-h-32 overflow-y-auto list-disc pl-5">
          <li v-for="item of linked" :key="item.id">{{ item.name }}</li>
        </ul>
        <Select v-model="selected" :options="options" option-label="name" option-value="id" class="w-full"
          :aria-label="$t('moveTo') + ' ' + noun" :placeholder="$t('chooseA') + ' ' + noun" :disabled="saving || creating" />
        <NewReference v-if="kind" :kind="kind" :colors="inventory.categories.value.map(c => c.color)" @created="selected = $event" @editing="creating = $event" />
      </template>
      <p v-else>{{ $t('this') }} {{ noun }} {{ $t('hasNoLinkedItemsContinueToReviewThe') }}</p>
      <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
    </div>
    <template #footer>
      <Button :label="$t('cancel')" severity="secondary" outlined autofocus :disabled="saving" @click="emit('close')" />
      <Button :label="$t('continue')" :disabled="!ready" :loading="saving" @click="remove" />
    </template>
  </Dialog>
</template>
