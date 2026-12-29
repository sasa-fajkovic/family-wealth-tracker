<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import { joined, type PlanLine } from '../../design/plan'
import BudgetActions, { type LineAction } from '../../design/family/BudgetActions.vue'
import Glyph from '../../design/Glyph.vue'
import { tr } from '../../i18n'
import { budgetMoney, dayLabel } from '../../utils/budget'
import AmountCell from './AmountCell.vue'
import NoteMark from './NoteMark.vue'
import PaymentMark from './PaymentMark.vue'

const props = defineProps<{ line: PlanLine; before?: string; edits: BudgetEdits; actions: LineAction[]; to: RouteLocationRaw }>()
defineEmits<{ note: [opener: HTMLElement] }>()
const { typed, removed, recorded, invalid, type, leave, escape } = props.edits
const changed = computed(() => props.edits.edited(props.line.key))
const removal = computed(() => removed.get(props.line.key))
const gone = computed(() => props.edits.isGone(props.line.key))
const noted = computed(() => !!props.line.note && !props.line.skipped && !gone.value)
const details = computed(() => {
  const { key, owner, date, detail, previous, cents, expected, skipped } = props.line
  if (skipped) return joined(owner, tr('skippedThisMonth'))
  if (changed.value || removal.value) return joined(owner, changed.value && tr('wasAmount', { amount: budgetMoney(recorded(key)) }), removal.value?.label)
  const before = previous !== null && !(expected && previous === cents) && `${props.before ?? tr('lastMonth')}: ${budgetMoney(previous)}`
  return joined(!!date && dayLabel(date), detail, before)
})
</script>

<template>
  <li class="plan-row" :class="{ grey: line.expected || line.skipped || gone }" :data-line="line.key">
    <Glyph :name="line.name" :icon="line.icon" :type="line.type" :color="line.color" :item-color="line.itemColor" />
    <div class="plan-name">
      <RouterLink :to="to">{{ line.name }}</RouterLink>
      <small v-if="details || line.payment || noted" :class="{ changed: changed || removal }">
        <PaymentMark :payment="line.payment" />
        <button v-if="noted" type="button" class="note-open" :aria-label="$t('noteFor', { name: line.name })" @click="$emit('note', $event.currentTarget as HTMLElement)"><NoteMark :note="line.note" /></button>
        {{ details }}
      </small>
      <small v-if="line.warning" class="short">{{ line.warning }}</small>
    </div>
    <component :is="line.skipped || gone ? 's' : 'span'" v-if="line.expected || line.skipped || line.fixed || gone" class="plan-amount">{{ budgetMoney(gone ? recorded(line.key) : line.cents) }}</component>
    <AmountCell v-else :label="line.name" :cents="line.cents" :draft="typed.get(line.key)" :invalid="invalid(line.key)" :changed="changed"
      @type="type(line.key, $event)" @leave="leave(line.key)" @escape="escape(line.key, $event)" />
    <i v-if="line.fixed" class="line-menu" />
    <BudgetActions v-else :name="line.name" :actions="actions" />
  </li>
</template>
