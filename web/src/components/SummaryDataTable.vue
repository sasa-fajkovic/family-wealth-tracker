<script setup lang="ts">
import type { SummaryResponse } from '../types'
import { formatMonth } from '../utils/format'
import { eurFmt as fmt } from '../utils/formatters'
import { hasObservation } from '../utils/observations'
defineProps<{ data: SummaryResponse; title: string }>()
</script>
<template>
  <details class="mb-4 text-sm"><summary class="cursor-pointer font-medium">{{ $t('view') }} {{ title }} {{ $t('data') }}</summary>
    <div class="overflow-x-auto"><table class="wt-data-table"><caption class="sr-only">{{ title }} {{ $t('valuesByMonth') }}</caption>
      <thead><tr><th scope="col">{{ $t('month') }}</th><th scope="col">{{ $t('timeframe') }}</th><th scope="col">{{ $t('total') }}</th><th v-for="series in data.series" :key="series.category_id" scope="col">{{ series.category_name }}</th></tr></thead>
      <tbody><tr v-for="(month, i) in data.months" :key="month"><th scope="row">{{ formatMonth(month, 'short') }}</th><td>{{ data.current_month && month.slice(0, 7) > data.current_month ? $t('future') : $t('pastCurrent') }}</td><td>{{ hasObservation(data, i) ? fmt.format(data.totals[i] ?? 0) : '—' }}</td><td v-for="series in data.series" :key="series.category_id">{{ hasObservation(data, i, series.category_id) ? fmt.format(series.values[i] ?? 0) : '—' }}</td></tr></tbody>
    </table></div>
  </details>
</template>
