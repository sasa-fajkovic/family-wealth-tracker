<script setup lang="ts">
import { computed } from 'vue'
import ChartCard from '../components/ui/ChartCard.vue'
import DistributionRing from './DistributionRing.vue'
import type { SummaryResponse } from '../types'
import { formatEur } from '../utils/format'
import { owed } from '../utils/debts'
import { hasObservation } from '../utils/observations'

const props = defineProps<{ data: SummaryResponse }>()
const assets = computed(() => props.data.category_breakdown.filter(row => row.category_type === 'asset'))
const slices = computed(() => assets.value.filter(row => row.value > 0)
  .map(row => ({ id: row.category_id, label: row.category_name, color: row.color, value: row.value })))
const hasNegative = computed(() => assets.value.some(row => row.value < 0))
const hasAssets = computed(() => hasObservation(props.data, props.data.months.length - 1, undefined, 'asset'))
const hasDebt = computed(() => hasObservation(props.data, props.data.months.length - 1, undefined, 'liability'))
</script>

<template>
  <ChartCard :title="$t('assetMix')" class="asset-mix">
    <DistributionRing :slices="slices" :title="hasNegative ? $t('positiveAssets') : $t('assets')" />
    <p v-if="hasNegative" class="mix-note">{{ $t('sharesUsePositiveBalancesGrossAssetsIncludeNegative') }}</p>
    <dl class="asset-totals">
      <div>
        <dt>{{ $t('grossAssets') }}</dt>
        <dd>{{ formatEur(hasAssets ? data.gross_assets : null) }}</dd>
      </div>
      <div v-if="hasDebt">
        <dt>{{ $t('debt') }}</dt>
        <dd>{{ formatEur(owed(data.total_liabilities)) }}</dd>
      </div>
    </dl>
  </ChartCard>
</template>

<style scoped>
.asset-totals { border-top: 1px solid var(--wt-surface-border); display: flex; flex-wrap: wrap; gap: .55rem 1rem; justify-content: space-between; margin-top: .65rem; padding-top: .8rem; }
.asset-totals dt,.mix-note { color: var(--wt-text-muted); font-size: .79rem; }
.mix-note { margin-top: .35rem; }
.asset-totals dd { font-weight: 600; font-variant-numeric: tabular-nums; font-size: .9rem; }
.asset-mix :deep(.house-ring) { --diameter: clamp(8rem,33cqi,14rem); }
</style>
