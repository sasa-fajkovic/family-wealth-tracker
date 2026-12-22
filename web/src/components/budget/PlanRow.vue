<script setup lang="ts">
import { computed } from 'vue'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import type { PlanLine } from '../../design/plan'
import BudgetActions, { type LineAction } from '../../design/family/BudgetActions.vue'
import Glyph from '../../design/Glyph.vue'
import { tr } from '../../i18n'
import { budgetMoney, dayLabel } from '../../utils/budget'
import AmountCell from './AmountCell.vue'

const props = defineProps<{ line: PlanLine; edits: BudgetEdits; actions: LineAction[] }>()
defineEmits<{ edit: [opener: HTMLElement] }>()
const { typed, failed, invalid, commit, cancel } = props.edits
const details = computed(() => {
  const { date, detail, previous, cents, was: text = 'wasAmount' } = props.line
  const was = previous !== null && previous !== cents ? tr(text, { amount: budgetMoney(previous) }) : ''
  return [date && dayLabel(date), detail, was].filter(Boolean).join(' · ')
})
</script>

<template>
  <li class="plan-row" :data-line="line.key">
    <Glyph :name="line.name" :icon="line.icon" :type="line.type" :color="line.color" :item-color="line.itemColor" />
    <div class="plan-name">
      <button type="button" :aria-label="$t('editName', { name: line.name })" @click="$emit('edit', $event.currentTarget as HTMLElement)">{{ line.name }}</button>
      <small v-if="details">{{ details }}</small>
      <small v-if="line.warning" class="short">{{ line.warning }}</small>
    </div>
    <AmountCell :label="line.name" :cents="line.cents" :draft="typed.get(line.key)" :invalid="invalid(line.key)" :unsaved="failed.has(line.key)"
      @type="typed.set(line.key, $event)" @commit="commit(line.key)" @cancel="cancel(line.key)" />
    <BudgetActions :name="line.name" :actions="actions" />
  </li>
</template>
