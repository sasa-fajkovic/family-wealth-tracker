<script setup lang="ts">
import ActionLink from '../../components/ui/ActionLink.vue'
import { computed } from 'vue'
import { ArrowRight, Plus } from '@lucide/vue'
import type { BudgetIcon } from '../../types/budget'
import { budgetMoney } from '../../utils/budget'
import { distinctColors, planColor } from '../planColors'
import Glyph from '../Glyph.vue'

const props = defineProps<{
  month: string
  focus: 'costs' | 'pockets'
  rows: { id?: string; label: string; amount: number; icon?: BudgetIcon }[]
}>()
const costs = computed(() => props.focus === 'costs')
const color = computed(() => costs.value ? planColor : distinctColors(props.rows.map(r => r.label), 'pockets'))
const visible = computed(() => props.rows.slice(0, 4))
const largest = computed(() => Math.max(1, ...visible.value.map(row => row.amount)))
const query = computed(() => ({ month: props.month, focus: props.focus }))
</script>

<template>
  <section class="wt-card family-panel envelopes" :class="focus">
    <header>
      <h2>{{ costs ? $t('expenseEnvelopes') : $t('pocketTargets') }}</h2>
      <RouterLink :to="{path:'/budget', query}" :aria-label="$t('all') + ' ' + focus">
        {{ rows.length > visible.length ? $t('all') + ' ' + rows.length : $t('view') }}<ArrowRight />
      </RouterLink>
    </header>
    <div v-if="visible.length" class="envelope-rows">
      <RouterLink v-for="row of visible" :key="row.id ?? row.label" :style="{ '--color': color(row.label) }"
        :to="{path:'/budget', query: { ...query, ...(costs ? { group: row.label } : { pocket: row.id }) } }">
        <Glyph :icon="row.icon" :color="color(row.label)" :name="row.label" :type="costs ? 'costs' : 'pocket'" />
        <span>{{ row.label }}</span>
        <b>{{ budgetMoney(row.amount) }}</b>
        <span class="home-meter"><i :style="{ width: Math.max(0, row.amount) / largest * 100 + '%' }" /></span>
      </RouterLink>
    </div>
    <ActionLink v-else class="family-text-link" :to="{path:'/budget', query: { ...query, add: costs ? 'cost' : 'pocket' } }">
      <Plus />{{ costs ? $t('addAnExpense') : $t('addAPocket') }}
    </ActionLink>
  </section>
</template>
