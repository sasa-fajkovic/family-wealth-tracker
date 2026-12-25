<script setup lang="ts">
import { useId } from 'vue'
import { ChevronRight, Plus } from '@lucide/vue'
import type { CostRow } from '../../types/budget'
import { budgetMoney } from '../../utils/budget'

defineProps<{ group: { id: string; name: string; color: string; rows: CostRow[]; total: number }; open: boolean; fixed?: boolean }>()
defineEmits<{ toggle: []; add: [opener: HTMLElement] }>()
const id = useId()
</script>

<template>
  <div class="cost-group" :class="{ grey: fixed }" :data-group="group.id" :style="{ '--tint': group.color }">
    <div class="group-head">
      <h3>
        <button type="button" :aria-expanded="open" :aria-controls="id" @click="$emit('toggle')">
          <ChevronRight aria-hidden="true" /><span>{{ group.name }} <small>{{ group.rows.length }}</small></span><b>{{ budgetMoney(group.total) }}</b>
        </button>
      </h3>
      <button v-if="group.id && !fixed" type="button" class="group-add" :aria-label="$t('addCostTo', { name: group.name })" :title="$t('addCostTo', { name: group.name })"
        @click="$emit('add', $event.currentTarget as HTMLElement)">
        <Plus aria-hidden="true" />
      </button>
    </div>
    <ul v-if="open" :id="id"><slot /></ul>
  </div>
</template>
