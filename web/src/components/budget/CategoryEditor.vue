<script setup lang="ts">
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { computed, provide, ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import ChoiceField from '../ui/ChoiceField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import IconField from '../ui/IconField.vue'
import type { BudgetState } from '../../types/budget'
import { categoryName, monthName } from '../../utils/budget'
import { budgetCategories, categoryIcon, updateCategory, type CategoryAction } from '../../utils/budgetCategories'

const confirmDanger = useDangerConfirm()
const props = defineProps<{
  action: CategoryAction; state: BudgetState; month: string; visibleNames: string[]
  saving: boolean; conflict: boolean; problem: string
}>()
const emit = defineEmits<{ close: []; reload: []; save: [next: BudgetState, category: string] }>()
const { action, state, month } = props
const section = action.section === 'income' ? 'Income' : 'Costs'
const original = action.kind === 'add' ? '' : action.name
const originalIcon = categoryIcon(state.budget, action.section, original)
const icon = ref(originalIcon)
const iconOnly = computed(() => action.kind === 'rename' && name.value === original && icon.value !== originalIcon)
const removing = action.kind === 'remove'
const title = removing ? 'Remove category?' : action.kind === 'rename' ? 'Rename category' : 'Add ' + (action.section === 'income' ? 'income' : 'cost') + ' category'
const locked = computed(() => props.saving || props.conflict)
provide('choicesLocked', locked)
const scope = ref<'forward' | 'all'>('forward')
const from = computed(() => scope.value === 'all' ? '' : month)
const scopes = [
  { label: monthName(month) + ' and future months', value: 'forward' as const },
  { label: 'All months, including past budgets', value: 'all' as const },
]
const candidates = computed(() => budgetCategories(state.budget, from.value, action.section))
const alternatives = computed(() => candidates.value.filter(name => name.toLowerCase() !== original.toLowerCase()))
const hasItems = computed(() => budgetCategories({ rules: state.budget.rules, one_offs: state.budget.one_offs }, from.value, action.section).includes(original))
const moveItems = ref(action.kind !== 'add' && !action.empty)
const move = computed(() => removing && hasItems.value && moveItems.value)
const draft = ref(removing ? (original.toLowerCase() === 'uncategorized' ? '' : 'Uncategorized') : original)
const name = computed(() => {
  if (removing && !move.value) return ''
  return action.kind === 'rename' ? draft.value.trim() : categoryName(candidates.value, draft.value)
})
const validation = computed(() => {
  const lower = name.value.toLowerCase()
  if (removing) return move.value && lower === original.toLowerCase() ? 'Choose a different category.' : ''
  if (action.kind === 'add' && props.visibleNames.some(n => n.toLowerCase() === lower)) {
    return 'This category is already in ' + section + '. Use its + button to add an item.'
  }
  if (action.kind === 'rename' && candidates.value.some(n => n !== original && n.toLowerCase() === lower)) {
    return 'That category already exists. To merge them, remove this category and move its items there.'
  }
  return ''
})
const canSave = computed(() => !locked.value && !validation.value &&
  (removing && !move.value || iconOnly.value || !!name.value && name.value !== original))

async function submit() {
  if (!canSave.value) return
  if (removing && !await confirmDanger({
    title: `Remove “${original}” from ${section}?`,
    message: `${from.value ? 'From ' + monthName(month) + ' onward' : 'Across all months'}, ${move.value ? 'move matching items to “' + name.value + '” and remove the category' : 'remove this category where it is empty'}. Your totals stay the same.`,
    action: 'Confirm removal',
  })) return
  const next = updateCategory(state, action, from.value, name.value, icon.value)
  emit('save', next, name.value)
}
</script>

<template>
  <Dialog visible modal :header="title" :dismissable-mask="!saving" :draggable="false" :closable="!saving" :close-on-escape="!saving"
    :style="{ width: '28rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="emit('close')">
    <form id="category-editor" class="wt-fields grid gap-4 text-sm" @submit.prevent="submit">
      <p v-if="removing">Remove <strong>{{ original }}</strong> from {{ section }}?</p>
      <div v-else class="category-name">
        <IconField v-model="icon" kind="category" :section="action.section" :name="draft" />
        <label class="wt-choice">Category name
          <input v-model="draft" required autofocus :placeholder="action.section === 'income' ? 'e.g. Salary' : 'e.g. Subscriptions'"
            :disabled="locked" :aria-invalid="!!validation" @focus="($event.target as HTMLInputElement).select()">
        </label>
      </div>
      <ChoiceField v-if="action.kind !== 'add' && !iconOnly" v-model="scope" label="Applies to" :options="scopes" />
      <p v-if="action.kind === 'add'">Appears every month starting in {{ monthName(month) }}.</p>
      <p v-else-if="iconOnly">Changes the category icon in all months.</p>
      <p v-else-if="action.kind === 'rename'">Renames “{{ original }}” and updates its items in {{ section }}. Amounts and dates stay the same.</p>
      <template v-else-if="hasItems">
        <label v-if="action.empty" class="flex items-center gap-2">
          <input v-model="moveItems" type="checkbox" :disabled="locked"> Move items in other months too
        </label>
        <template v-if="move">
          <SuggestionField v-model="draft" label="Move items to" :options="alternatives" required placeholder="Select or type a category" />
          <p>All matching items move together, including one-offs and scheduled changes. Your totals stay the same.</p>
        </template>
        <p v-else>Only empty rows disappear. Months with items keep this category.</p>
      </template>
      <p v-else>This category is empty. No items will be removed.</p>
      <p v-if="validation || problem" role="alert" class="danger">{{ validation || problem }}</p>
    </form>
    <template #footer>
      <Button label="Cancel" severity="secondary" outlined :disabled="saving" :autofocus="removing" @click="emit('close')" />
      <Button v-if="conflict" label="Reload budget" @click="emit('reload')" />
      <Button v-else type="submit" form="category-editor" :severity="removing ? 'danger' : undefined"
        :label="removing ? 'Remove category' : iconOnly ? 'Save icon' : action.kind === 'rename' ? 'Rename category' : 'Create category'" :disabled="!canSave" />
    </template>
  </Dialog>
</template>

<style scoped>
form { overflow-wrap: anywhere; }
.category-name { display: flex; align-items: end; gap: .75rem; }
.category-name label { flex: 1; min-width: 0; }
.danger { color: var(--wt-danger); }
</style>
