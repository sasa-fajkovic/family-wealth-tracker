<script setup lang="ts">
import { Plus } from '@lucide/vue'
import { partLabels, type PlanPart } from '../../design/plan'
import PlanIcon from '../../design/PlanIcon.vue'
import { budgetMoney } from '../../utils/budget'
import { formatMonth } from '../../utils/format'
import FullCard from '../ui/FullCard.vue'
import FullTitle from '../ui/FullTitle.vue'
import HelpMark from '../ui/HelpMark.vue'

defineOptions({ inheritAttrs: false })
const helps = { income: 'helpIncome', costs: 'helpCosts', pockets: 'helpPockets', wealth: 'helpWealth' } as const
defineProps<{ part: PlanPart; month: string; total: number; addLabel?: string }>()
defineEmits<{ add: [opener: HTMLElement] }>()
</script>

<template>
  <FullCard v-slot="{ to, shown }" :name="part" :page="$t('plan')" :note="formatMonth(month)">
    <section :id="'plan-' + part" v-bind="$attrs" class="wt-card plan-section" :class="part" :aria-labelledby="'plan-title-' + part">
      <header>
        <PlanIcon :part="part" />
        <FullTitle :id="'plan-title-' + part" :title="$t(partLabels[part])" :to="to" :note="shown" />
        <HelpMark :text="$t(helps[part])" :about="$t(partLabels[part])" />
        <strong>{{ budgetMoney(total) }}</strong>
        <button v-if="addLabel" type="button" class="plan-add" :aria-label="addLabel" @click="$emit('add', $event.currentTarget as HTMLElement)">
          <Plus aria-hidden="true" /><span>{{ $t('add') }}</span>
        </button>
        <slot name="tool" />
      </header>
      <slot />
    </section>
  </FullCard>
</template>
