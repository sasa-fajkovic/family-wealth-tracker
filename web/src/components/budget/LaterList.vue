<script setup lang="ts">
import type { RepeatRow } from '../../types/budget'
import { budgetMoney, monthName } from '../../utils/budget'
import { everyText } from '../../utils/repeats'

const props = defineProps<{ part: 'income' | 'costs'; rows: RepeatRow[] }>()
defineEmits<{ edit: [row: RepeatRow, opener: HTMLElement] }>()
const storage = 'wealthtrack-later-' + props.part
const opened = localStorage.getItem(storage) === 'true'
function remember(event: Event) {
  localStorage.setItem(storage, String((event.target as HTMLDetailsElement).open))
}
</script>

<template>
  <details v-if="rows.length" class="later-list" :open="opened" @toggle="remember">
    <summary>{{ $t('comingLater', { count: rows.length }) }}</summary>
    <ul>
      <li v-for="row in rows" :key="row.id">
        <span class="plan-name">
          <button type="button" :aria-label="$t('editName', { name: row.name })" @click="$emit('edit', row, $event.currentTarget as HTMLElement)">{{ row.name }}</button>
          <small>{{ monthName(row.next) }}, {{ everyText(row.every) }}</small>
        </span>
        <b>{{ budgetMoney(row.amount_cents) }}</b>
      </li>
    </ul>
  </details>
</template>
