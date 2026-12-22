<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, useId } from 'vue'
import { ChevronDown, Plus } from '@lucide/vue'
import { planColor } from './planColors'
import type { Entry, Flow } from './flow'
import Distribution from './family/Distribution.vue'

const props = defineProps<{
  income: Entry[]
  costs: number
  pockets: (Entry & { id: string })[]
  left: number
  disabled: boolean
  incomplete: boolean
}>()
const emit = defineEmits<{ select: [target: Flow['target'], key: string]; add: [] }>()
const uid = 'allocations-' + useId()
const expanded = ref(localStorage.getItem('wealthtrack-budget-flow') !== 'closed')
function toggle() {
  expanded.value = !expanded.value
  localStorage.setItem('wealthtrack-budget-flow', expanded.value ? 'open' : 'closed')
}
const sources = computed<Flow[]>(() => [
  ...props.income.filter(item => item.value > 0).map((item) => ({
    ...item, key: item.label, id: 'income-' + item.label, color: item.color ?? planColor(item.label, 'income'), target: 'income' as const,
  })),
  ...(props.left < 0 ? [{ id: 'gap', label: tr('shortfall'), value: -props.left, color: 'var(--wt-danger)', target: 'all' as const }] : []),
])
const colors = ['fund', 'blue', 'gold', 'pink', 'in', 'main']
const destinations = computed<Flow[]>(() => [
  { id: 'costs', label: tr('expenses'), value: props.costs, color: 'var(--chart-out)', target: 'costs' },
  ...props.pockets.map((p, i) => ({
    ...p, key: p.id, id: 'pocket-' + p.id, color: p.color ?? 'var(--chart-' + colors[i % colors.length] + ')', target: 'pockets' as const,
  })),
  ...(props.left > 0 ? [{ id: 'left', label: tr('toAllocate'), value: props.left, color: 'var(--chart-rest)', target: 'all' as const }] : []),
])
const total = computed(() => sources.value.reduce((sum, item) => sum + item.value, 0))

</script>

<template>
  <section class="wt-card budget-flow" :aria-label="$t('whereItGoes')">
    <div class="flow-head">
      <button type="button" class="flow-toggle" :aria-expanded="expanded" :aria-controls="uid" @click="toggle">
        <ChevronDown aria-hidden="true" />{{ $t('whereItGoes') }}
      </button>
      <button type="button" class="add-pocket" :disabled="disabled" @click="emit('add')"><Plus />{{ $t('addPocket') }}</button>
    </div>
    <Distribution v-if="expanded" :id="uid" :sources="sources" :destinations="destinations" :total="total" :left="left" :incomplete="incomplete"
      @select="r => emit('select', r.target, r.key ?? '')" />
  </section>
</template>

<style scoped>
.budget-flow { margin-top: .75rem; padding: .6rem var(--panel-pad); container-type: inline-size; }
.flow-head, button { display: flex; align-items: center; gap: .55rem; }
.flow-head { justify-content: space-between; }
button { background: none; color: var(--wt-text); font-size: .86rem; font-weight: 600; min-width: 0; border-radius: .6rem; }
button:enabled { cursor: pointer; }
button:disabled { opacity: .5; }
.flow-toggle, .add-pocket { min-height: 2rem; }
.flow-toggle { gap: .4rem; font-size: 1.03rem; font-weight: 650; }
.flow-head svg { width: 1rem; height: 1rem; }
.flow-toggle[aria-expanded=false] svg { transform: rotate(-90deg); }
.add-pocket { color: var(--wt-accent); padding-inline: .5rem; gap: .3rem; }
.add-pocket:enabled:hover { background: var(--wt-selected); }
.flow-toggle:hover { color: var(--wt-accent); }
@container (max-width: 44rem) {
  .flow-toggle { font-size: .95rem; }
  .add-pocket { font-size: .75rem; padding-inline: 0; }
}
</style>
