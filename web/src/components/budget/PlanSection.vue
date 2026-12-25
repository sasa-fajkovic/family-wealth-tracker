<script setup lang="ts">
import { Plus } from '@lucide/vue'
import type { PlanPart } from '../../design/plan'
import PlanIcon from '../../design/PlanIcon.vue'
import { budgetMoney } from '../../utils/budget'

defineProps<{ part: PlanPart; title: string; total: number; addLabel?: string }>()
defineEmits<{ add: [opener: HTMLElement] }>()
</script>

<template>
  <section :id="'plan-' + part" class="wt-card plan-section" :class="part" :aria-labelledby="'plan-title-' + part">
    <header>
      <PlanIcon :part="part" />
      <h2 :id="'plan-title-' + part" tabindex="-1">{{ title }}</h2>
      <strong>{{ budgetMoney(total) }}</strong>
      <button v-if="addLabel" type="button" class="plan-add" :aria-label="addLabel" @click="$emit('add', $event.currentTarget as HTMLElement)">
        <Plus aria-hidden="true" /><span>{{ $t('add') }}</span>
      </button>
    </header>
    <slot />
  </section>
</template>
