<script setup lang="ts">
import { tr } from '../../i18n'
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
const section = action.section === 'income' ? tr('income') : tr('expenses')
const original = action.kind === 'add' ? '' : action.name
const originalIcon = categoryIcon(state.budget, action.section, original)
const icon = ref(originalIcon)
const iconOnly = computed(() => action.kind === 'rename' && name.value === original && icon.value !== originalIcon)
const removing = action.kind === 'remove'
const title = removing ? tr('removeCategory') : action.kind === 'rename' ? tr('renameCategory') : tr('add') + ' ' + (action.section === 'income' ? 'income' : 'expense') + ' category'
const locked = computed(() => props.saving || props.conflict)
provide('choicesLocked', locked)
const scope = ref<'forward' | 'all'>('forward')
const from = computed(() => scope.value === 'all' ? '' : month)
const scopes = [
  { label: monthName(month) + ' ' + tr('andFutureMonths'), value: 'forward' as const },
  { label: tr('allMonthsIncludingPastBudgets'), value: 'all' as const },
]
const candidates = computed(() => budgetCategories(state.budget, from.value, action.section))
const alternatives = computed(() => candidates.value.filter(name => name.toLowerCase() !== original.toLowerCase()))
const hasItems = computed(() => budgetCategories({ rules: state.budget.rules, one_offs: state.budget.one_offs }, from.value, action.section).includes(original))
const moveItems = ref(action.kind !== 'add' && !action.empty)
const move = computed(() => removing && hasItems.value && moveItems.value)
const draft = ref(removing ? (original.toLowerCase() === 'uncategorized' ? '' : tr('uncategorized')) : original)
const name = computed(() => {
  if (removing && !move.value) return ''
  return action.kind === 'rename' ? draft.value.trim() : categoryName(candidates.value, draft.value)
})
const validation = computed(() => {
  const lower = name.value.toLowerCase()
  if (removing) return move.value && lower === original.toLowerCase() ? tr('chooseADifferentCategory') : ''
  if (action.kind === 'add' && props.visibleNames.some(n => n.toLowerCase() === lower)) {
    return tr('thisCategoryIsAlreadyIn') + ' ' + section + '. Use its + button to add an item.'
  }
  if (action.kind === 'rename' && candidates.value.some(n => n !== original && n.toLowerCase() === lower)) {
    return tr('thatCategoryAlreadyExistsToMergeThemRemove')
  }
  return ''
})
const canSave = computed(() => !locked.value && !validation.value &&
  (removing && !move.value || iconOnly.value || !!name.value && name.value !== original))

async function submit() {
  if (!canSave.value) return
  if (removing && !await confirmDanger({
    title: tr('removeCategoryFrom', { original, section }),
    message: `${from.value ? tr('from') + ' ' + monthName(month) + ' onward' : tr('acrossAllMonths')}, ${move.value ? tr('moveMatchingItemsTo') + name.value + tr('andRemoveTheCategory') : tr('removeThisCategoryWhereItIsEmpty')}. Your totals stay the same.`,
    action: tr('confirmRemoval'),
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
      <p v-if="removing">{{ $t('remove') }} <strong>{{ original }}</strong> {{ $t('fromLabel') }} {{ section }}?</p>
      <div v-else class="category-name">
        <IconField v-model="icon" kind="category" :section="action.section" :name="draft" />
        <label class="wt-choice">{{ $t('categoryName') }}
          <input v-model="draft" required autofocus :placeholder="action.section === 'income' ? 'e.g. Salary' : 'e.g. Subscriptions'"
            :disabled="locked" :aria-invalid="!!validation" @focus="($event.target as HTMLInputElement).select()">
        </label>
      </div>
      <ChoiceField v-if="action.kind !== 'add' && !iconOnly" v-model="scope" :label="$t('appliesTo')" :options="scopes" />
      <p v-if="action.kind === 'add'">{{ $t('appearsEveryMonthStartingIn') }} {{ monthName(month) }}.</p>
      <p v-else-if="iconOnly">{{ $t('changesTheCategoryIconInAllMonths') }}</p>
      <p v-else-if="action.kind === 'rename'">{{ $t('renames') }}{{ original }}{{ $t('andUpdatesItsItemsIn') }} {{ section }}. Amounts and dates stay the same.</p>
      <template v-else-if="hasItems">
        <label v-if="action.empty" class="flex items-center gap-2">
          <input v-model="moveItems" type="checkbox" :disabled="locked"> {{ $t('moveItemsInOtherMonthsToo') }}
        </label>
        <template v-if="move">
          <SuggestionField v-model="draft" :label="$t('moveItemsTo')" :options="alternatives" required :placeholder="$t('chooseOrEnterACategory')" />
          <p>{{ $t('allMatchingItemsMoveTogetherIncludingOneOffs') }}</p>
        </template>
        <p v-else>{{ $t('onlyEmptyRowsDisappearMonthsWithItemsKeep') }}</p>
      </template>
      <p v-else>{{ $t('thisCategoryIsEmptyNoItemsWillBe') }}</p>
      <p v-if="validation || problem" role="alert" class="danger">{{ validation || problem }}</p>
    </form>
    <template #footer>
      <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" :autofocus="removing" @click="emit('close')" />
      <Button v-if="conflict" :label="$t('reloadBudget')" @click="emit('reload')" />
      <Button v-else type="submit" form="category-editor" :severity="removing ? 'danger' : undefined"
        :label="removing ? $t('removeCategoryLabel') : iconOnly ? $t('saveIcon') : action.kind === 'rename' ? $t('renameCategory') : $t('createCategory')" :disabled="!canSave" />
    </template>
  </Dialog>
</template>

<style scoped>
form { overflow-wrap: anywhere; }
.category-name { display: flex; align-items: end; gap: .75rem; }
.category-name label { flex: 1; min-width: 0; }
.danger { color: var(--wt-danger); }
</style>
