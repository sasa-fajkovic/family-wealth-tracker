<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Plus } from '@lucide/vue'
import ActionLink from '../../components/ui/ActionLink.vue'
import type { IconId } from '../../types'
import { budgetMoney } from '../../utils/budget'
import Glyph from '../Glyph.vue'

const props = defineProps<{
  month: string
  part: 'costs' | 'pockets'
  rows: { id: string; label: string; amount: number; color: string; icon?: IconId; iconColor?: string }[]
}>()
const costs = computed(() => props.part === 'costs')
const sorted = computed(() => [...props.rows].sort((a, b) => b.amount - a.amount))
const largest = computed(() => Math.max(1, ...props.rows.map(row => row.amount)))
const page = computed(() => costs.value
  ? { path: '/budget', query: { month: props.month, card: 'costs' } }
  : { path: '/pockets', query: { month: props.month } })
const link = (id: string) => costs.value ? { path: '/budget', query: { month: props.month, focus: id } } : { path: '/pocket', query: { month: props.month, item: id } }
</script>

<template>
  <section class="wt-card family-panel envelopes" :class="part">
    <header>
      <h2>{{ $t(part) }}</h2>
      <RouterLink :to="page">{{ costs ? $t('openCosts') : $t('openPockets') }}<ArrowRight /></RouterLink>
    </header>
    <div v-if="sorted.length" class="envelope-rows">
      <RouterLink v-for="row in sorted" :key="row.id" :style="{ '--color': row.color }" :to="link(row.id)">
        <Glyph :icon="row.icon" :color="row.color" :item-color="row.iconColor" :name="row.label" :type="costs ? 'costs' : 'pocket'" />
        <span>{{ row.label }}</span>
        <b :class="{ warning: row.amount < 0 }">{{ budgetMoney(row.amount) }}</b>
        <span class="home-meter"><i :style="{ width: Math.max(0, row.amount) / largest * 100 + '%' }" /></span>
      </RouterLink>
    </div>
    <ActionLink v-else class="family-text-link" :to="{ path: '/budget', query: { month, add: costs ? 'cost' : 'pocket' } }">
      <Plus />{{ costs ? $t('addCost') : $t('addAPocket') }}
    </ActionLink>
  </section>
</template>
