<script setup lang="ts">
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend, type ChartData } from 'chart.js'
import type { SummaryResponse } from '../types/index'
import { hasObservation } from '../utils/observations'
import { useTheme } from '../composables/useTheme'
import ChartCard from './ui/ChartCard.vue'
import { getChartTokens } from '../theme/tokens'
import { plannedPointRadius, plannedSegment, todayIndex } from '../utils/plannedChart'
import { trendChartOptions, trendLabels } from '../utils/trendChart'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend)

const props = defineProps<{ data: SummaryResponse }>()
const emit = defineEmits<{ 'point-click': [month: string] }>()

const { theme } = useTheme()
const labels = computed(() => trendLabels(props.data))
const today = computed(() => todayIndex(props.data))

const chartData = computed((): ChartData<'line'> => {
  const tokens = getChartTokens(theme.value === 'dark')
  return {
    labels: labels.value,
    datasets: [{
      label: 'Net Worth',
      data: props.data.totals.map((value, i) => hasObservation(props.data, i) ? value : null),
      borderColor: tokens.totalLine,
      backgroundColor: tokens.totalLine + '33',
      fill: true,
      tension: 0.2,
      pointRadius: plannedPointRadius(today.value),
      pointHoverRadius: 5,
      borderWidth: 3,
      segment: plannedSegment(today.value),
    }],
  }
})

const options = computed(() => trendChartOptions(theme.value === 'dark', today.value, labels.value, month => emit('point-click', month)))
</script>

<template>
  <ChartCard title="Net Worth Trend">
    <div class="h-[280px]">
      <Line aria-label="Net worth trend chart" :data="chartData" :options="options" />
    </div>
    <slot />
  </ChartCard>
</template>
