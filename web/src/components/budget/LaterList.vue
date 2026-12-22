<script setup lang="ts">
import { ref } from 'vue'
import type { RepeatRow } from '../../types/budget'
import { budgetMoney, monthName } from '../../utils/budget'
import { lineKey } from '../../utils/budgetAmounts'
import { everyText } from '../../utils/repeats'

const props = defineProps<{ part: 'income' | 'costs'; rows: RepeatRow[]; found?: boolean }>()
defineEmits<{ edit: [row: RepeatRow, opener: HTMLElement] }>()
const storage = 'wealthtrack-later-' + props.part
const opened = ref(localStorage.getItem(storage) === 'true')
function toggle(event: Event) {
  const list = (event.currentTarget as HTMLElement).closest('details')!
  list.open = !list.open
  if (props.found) return
  opened.value = list.open
  localStorage.setItem(storage, String(opened.value))
}
</script>

<template>
  <details v-if="rows.length" class="later-list" :open="opened || found">
    <summary @click.prevent="toggle">{{ $t('comingLater', { count: rows.length }) }}</summary>
    <ul>
      <li v-for="row in rows" :key="row.id" :data-line="lineKey(part === 'costs' ? 'cost' : part, row.id)">
        <span class="plan-name">
          <button type="button" :aria-label="$t('editName', { name: row.name })" @click="$emit('edit', row, $event.currentTarget as HTMLElement)">{{ row.name }}</button>
          <small>{{ monthName(row.next) }}, {{ everyText(row.every) }}</small>
        </span>
        <b>{{ budgetMoney(row.amount_cents) }}</b>
      </li>
    </ul>
  </details>
</template>
