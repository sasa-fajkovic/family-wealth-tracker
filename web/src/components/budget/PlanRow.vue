<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import type { PlanLine } from '../../design/plan'
import BudgetActions, { type LineAction } from '../../design/family/BudgetActions.vue'
import Glyph from '../../design/Glyph.vue'
import { tr } from '../../i18n'
import { budgetMoney, dayLabel } from '../../utils/budget'
import AmountCell from './AmountCell.vue'
import PaymentMark from './PaymentMark.vue'

const props = defineProps<{ line: PlanLine; edits: BudgetEdits; actions: LineAction[]; to: RouteLocationRaw }>()
const { typed, recorded, invalid, type, leave, escape } = props.edits
const changed = computed(() => props.edits.changed(props.line.key))
const details = computed(() => {
  const { key, date, detail, previous, cents, skipped, was: text = 'wasAmount' } = props.line
  if (skipped) return tr('skippedThisMonth')
  if (changed.value) return `${tr('notSavedYet')} · ${tr('wasAmount', { amount: budgetMoney(recorded(key)) })}`
  const was = previous !== null && previous !== cents ? tr(text, { amount: budgetMoney(previous) }) : ''
  return [date && dayLabel(date), detail, was].filter(Boolean).join(' · ')
})
</script>

<template>
  <li class="plan-row" :class="{ grey: line.expected || line.skipped }" :data-line="line.key">
    <Glyph :name="line.name" :icon="line.icon" :type="line.type" :color="line.color" :item-color="line.itemColor" />
    <div class="plan-name">
      <RouterLink :to="to">{{ line.name }}</RouterLink>
      <small v-if="details || line.payment" :class="{ changed }"><PaymentMark :payment="line.payment" /> {{ details }}</small>
      <small v-if="line.warning" class="short">{{ line.warning }}</small>
    </div>
    <component :is="line.skipped ? 's' : 'span'" v-if="line.expected || line.skipped || line.fixed" class="plan-amount">{{ budgetMoney(line.cents) }}</component>
    <AmountCell v-else :label="line.name" :cents="line.cents" :draft="typed.get(line.key)" :invalid="invalid(line.key)" :changed="changed"
      @type="type(line.key, $event)" @leave="leave(line.key)" @escape="escape(line.key, $event)" />
    <i v-if="line.fixed" class="line-menu" />
    <BudgetActions v-else :name="line.name" :actions="actions" />
  </li>
</template>
