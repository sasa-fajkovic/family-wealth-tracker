<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import Select from 'primevue/select'
import { saveExpense } from '../../api/client'
import { inventoryKey } from '../../design/inventory'
import NewReference from '../../design/NewReference.vue'
import { useDataRefresh } from '../../composables/useDataRefresh'
import type { HouseholdExpense, IconId } from '../../types'
import IconField from '../ui/IconField.vue'

const props = defineProps<{ item?: HouseholdExpense; category?: string }>()
const emit = defineEmits<{ close: [] }>()
const inventory = inject(inventoryKey)!
const { notifyReferenceDataChanged } = useDataRefresh()
const categories = computed(() => inventory.categories.value.filter(c => c.type === 'expense'))
const categoryId = ref(props.item?.category_id ?? props.category ?? (categories.value.length === 1 ? categories.value[0].id : undefined))
const selected = computed(() => categories.value.find(c => c.id === categoryId.value))
const name = ref(props.item?.name ?? '')
const icon = ref<IconId | undefined>(props.item?.icon ?? undefined)
const iconColor = ref(props.item?.icon_color ?? undefined)
const error = ref('')
const creating = ref(false)
const saving = ref(false)
const ready = computed(() => name.value.trim() && selected.value && !saving.value && !creating.value)
async function save() {
  if (!ready.value || !selected.value) return
  saving.value = true
  const colorChange = iconColor.value === (props.item?.icon_color ?? undefined) ? {} : { icon_color: iconColor.value ?? null }
  try {
    await saveExpense({ name: name.value.trim(), category_id: selected.value.id, icon: icon.value ?? null, ...colorChange }, props.item?.id)
    notifyReferenceDataChanged()
    emit('close')
  } catch (e) {
    error.value = e instanceof Error ? e.message : tr('couldNotSaveThisExpense')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog visible modal :header="item ? $t('editExpense') : $t('addExpense')" :draggable="false" :closable="!saving"
    :style="{ width: 'min(30rem, calc(100vw - 2rem))' }" :close-on-escape="!saving" :dismissable-mask="!saving"
    @update:visible="emit('close')">
    <fieldset class="wt-fields m-0 grid min-w-0 gap-4 border-0 p-0" :disabled="saving">
      <div class="flex items-end gap-3">
        <IconField v-model="icon" v-model:item-color="iconColor" kind="item" household :name="name" section="costs" :category="selected?.name"
          :color="selected?.color" :fallback="selected?.icon" />
        <label class="min-w-0 flex-1">{{ $t('name') }}
          <input v-model="name" class="wt-field w-full" type="text" autofocus required :placeholder="$t('netflix')" @keydown.enter.prevent="save">
        </label>
      </div>
      <div>
        <label id="expense-category-label">{{ $t('category') }}</label>
        <Select v-if="categories.length" v-model="categoryId" class="w-full" aria-labelledby="expense-category-label"
          :options="categories" option-label="name" option-value="id" :placeholder="$t('chooseACategory')" />
        <p v-else class="mt-1 text-sm">{{ $t('createYourFirstExpenseCategorySuchAsSubscriptions') }}</p>
        <NewReference kind="expense" :colors="categories.map(c => c.color)" @created="categoryId = $event" @editing="creating = $event" />
      </div>
      <p class="text-sm">{{ item?.linked ? $t('changesApplyToMatchingPaymentsAcrossAllMonths') : $t('setTheAmountAndPaymentDatesWhenYou') }}</p>
      <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
    </fieldset>
    <template #footer>
      <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="emit('close')" />
      <Button :label="$t('save')" :disabled="!ready" :loading="saving" @click="save" />
    </template>
  </Dialog>
</template>
