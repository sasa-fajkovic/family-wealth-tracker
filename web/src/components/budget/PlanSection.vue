<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import { Maximize2, Plus } from '@lucide/vue'
import type { PlanPart } from '../../design/plan'
import PlanIcon from '../../design/PlanIcon.vue'
import { budgetMoney } from '../../utils/budget'

defineProps<{ part: PlanPart; title: string; total?: number; addLabel?: string; to?: RouteLocationRaw }>()
defineEmits<{ add: [opener: HTMLElement] }>()
</script>

<template>
  <section :id="'plan-' + part" class="wt-card plan-section" :class="part" :aria-labelledby="'plan-title-' + part">
    <header>
      <PlanIcon v-if="total !== undefined" :part="part" />
      <h2 :id="'plan-title-' + part" tabindex="-1"><RouterLink v-if="to" :to="to">{{ title }}<Maximize2 aria-hidden="true" /></RouterLink><template v-else>{{ title }}</template></h2>
      <strong v-if="total !== undefined">{{ budgetMoney(total) }}</strong>
      <button v-if="addLabel" type="button" class="plan-add" :aria-label="addLabel" @click="$emit('add', $event.currentTarget as HTMLElement)">
        <Plus aria-hidden="true" /><span>{{ $t('add') }}</span>
      </button>
      <slot name="tool" />
    </header>
    <slot />
  </section>
</template>
