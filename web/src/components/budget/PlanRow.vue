<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { BudgetEdits } from '../../composables/useBudgetEdits'
import { joined, paidFromPockets, type PlanLine } from '../../design/plan'
import BudgetActions, { type LineAction } from '../../design/family/BudgetActions.vue'
import Glyph from '../../design/Glyph.vue'
import { tr } from '../../i18n'
import { budgetMoney, dayLabel } from '../../utils/budget'
import HelpMark from '../ui/HelpMark.vue'
import AmountCell from './AmountCell.vue'
import NoteMark from './NoteMark.vue'
import PaymentMark from './PaymentMark.vue'

const props = defineProps<{ line: PlanLine; before?: string; edits: BudgetEdits; actions: LineAction[]; to: RouteLocationRaw }>()
defineEmits<{ note: [opener: HTMLElement]; payment: [id: string, opener: HTMLElement] }>()
const { typed, recorded, invalid, type, leave, escape } = props.edits
const changed = computed(() => props.edits.edited(props.line.key))
const gone = computed(() => props.edits.isGone(props.line.key))
const noted = computed(() => !!props.line.note && !props.line.skipped && !gone.value)
const change = computed(() => props.edits.changeText(props.line.key))
const fixed = computed(() => props.line.expected || props.line.skipped || props.line.fixed || props.line.auto || gone.value)
const total = computed(() => props.line.cents + paidFromPockets(props.line))
const planned = computed(() => !!props.line.cents || !!change.value)
const single = computed(() => !planned.value && props.line.paid?.length === 1)
const details = computed(() => {
  const { owner, date, detail, previous, cents, expected, skipped, paid, closed } = props.line
  const ended = closed && tr('closedLabel')
  if (skipped) return joined(owner, tr('skippedThisMonth'))
  if (change.value && !paid) return joined(ended, owner, change.value)
  const before = previous !== null && !(expected && previous === cents) && `${props.before ?? tr('lastMonth')}: ${budgetMoney(previous)}`
  return joined(ended, !paid && !!date && dayLabel(date), detail, before)
})
</script>

<template>
  <li class="plan-row" :class="{ grey: line.expected || line.skipped || (gone && !line.paid) || (line.closed && !total), split: line.paid, flows: line.flow }" :data-line="line.key">
    <Glyph :name="line.name" :icon="line.icon" :type="line.type" :color="line.color" :item-color="line.itemColor" />
    <div class="plan-name">
      <RouterLink :to="to"><s v-if="line.closed">{{ line.name }}</s><template v-else>{{ line.name }}</template></RouterLink>
      <small v-if="details || line.payment || noted" :class="{ changed: change && !line.paid }">
        <PaymentMark :payment="line.payment" />
        <button v-if="noted" type="button" class="note-open" :aria-label="$t('noteFor', { name: line.name })" @click="$emit('note', $event.currentTarget as HTMLElement)"><NoteMark :note="line.note" /></button>
        {{ details }} <HelpMark v-if="line.auto" :text="$t('helpToMove')" :about="line.name" />
      </small>
      <small v-if="line.warning" class="short">{{ line.warning }}</small>
    </div>
    <strong v-if="line.paid" class="plan-amount">{{ budgetMoney(total) }}</strong>
    <component :is="line.skipped || gone ? 's' : 'span'" v-else-if="fixed" class="plan-amount" :class="{ auto: line.auto && !line.expected }">{{ budgetMoney(gone ? recorded(line.key) : line.cents) }}</component>
    <AmountCell v-else :label="line.name" :cents="line.cents" :draft="typed.get(line.key)" :invalid="invalid(line.key)" :changed="changed"
      @type="type(line.key, $event)" @leave="leave(line.key)" @escape="escape(line.key, $event)" />
    <BudgetActions v-if="actions.length" :name="line.name" :actions="actions" />
    <i v-else class="line-menu" />
    <small v-if="line.flow" class="plan-flow">{{ line.flow }}</small>
    <ul v-if="line.paid" class="plan-parts">
      <li v-if="planned">
        <small :class="{ changed: change }">{{ joined($t('fromIncome'), change || (!!line.date && dayLabel(line.date))) }}</small>
        <component :is="gone ? 's' : 'span'" v-if="fixed" class="plan-amount">{{ budgetMoney(gone ? recorded(line.key) : line.cents) }}</component>
        <AmountCell v-else :label="line.name" :cents="line.cents" :draft="typed.get(line.key)" :invalid="invalid(line.key)" :changed="changed"
          @type="type(line.key, $event)" @leave="leave(line.key)" @escape="escape(line.key, $event)" />
      </li>
      <li v-for="payment in line.paid" :key="payment.id">
        <button type="button" aria-haspopup="dialog" @click="$emit('payment', payment.id, $event.currentTarget as HTMLElement)">
          <NoteMark :note="payment.note" /> {{ joined($t('fromPocket', { name: payment.pocket }), dayLabel(payment.date)) }}
        </button>
        <span v-if="!single" class="plan-amount">{{ budgetMoney(payment.amount_cents) }}</span>
      </li>
    </ul>
  </li>
</template>
