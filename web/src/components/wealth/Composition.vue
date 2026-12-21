<script setup lang="ts">
import { computed } from 'vue'
import type { CategoryComparison } from '../../utils/wealthComparisons'
import { eurFmt, pctFmt } from '../../utils/formatters'
import ChartCard from '../ui/ChartCard.vue'
import ChartDataTable from '../ChartDataTable.vue'

const props = defineProps<{ rows: CategoryComparison[] }>()
const ordered = computed(() => props.rows.filter(row => row.magnitude > 0).sort((a, b) => b.magnitude - a.magnitude))
const table = computed(() => ordered.value.map(row => [row.category_name, eurFmt.format(row.value), percent(row.share)]))

function percent(share: number) {
  return share > 0 && share < .0005 ? '<0,1 %' : pctFmt.format(share)
}
</script>

<template>
  <ChartCard :title="$t('wealthComposition')" :subtitle="$t('eachShareCountsTheSizeOfTheBalance')">
    <template v-if="ordered.length">
      <div class="composition">
        <div class="strip" aria-hidden="true">
          <div v-for="row in ordered" :key="row.category_id" :style="{ flexGrow: row.share, backgroundColor: row.color }" />
        </div>
        <div class="shares">
          <div v-for="row in ordered" :key="row.category_id" class="share" :style="{ '--tint': row.color }">
            <div class="name">
              <i aria-hidden="true" />{{ row.category_name }}<small v-if="row.category_type === 'liability'">{{ $t('debt') }}</small>
            </div>
            <strong>{{ eurFmt.format(row.value) }}</strong>
            <span>{{ percent(row.share) }}</span>
            <div class="meter" aria-hidden="true"><div :style="{ width: row.share * 100 + '%' }" /></div>
          </div>
        </div>
      </div>
      <ChartDataTable :title="$t('wealthCompositionLabel')" :columns="[$t('category'), $t('balance'), $t('share')]" :rows="table" />
    </template>
    <p v-else class="text-sm text-gray-500 dark:text-zinc-400">{{ $t('addBalancesToSeeTheBreakdown') }}</p>
  </ChartCard>
</template>

<style scoped>
.composition { container-type: inline-size; font-size: .88rem; font-variant-numeric: tabular-nums; }
.strip { display: flex; height: 1.6rem; margin-block: 1rem 1.15rem; overflow: hidden; border-radius: .55rem; gap: 2px; }
.strip div { min-width: 1px; }
.shares { display: grid; column-gap: 2.5rem; }
.share { display: grid; grid-template-columns: minmax(0, 1fr) auto 4rem; align-items: baseline; gap: .45rem .65rem; padding: .66rem 0; }
.name { display: flex; align-items: center; gap: .5rem; overflow-wrap: anywhere; font-weight: 600; }
.name i { flex: 0 0 .58rem; aspect-ratio: 1; background: var(--tint); border-radius: 50%; }
.name small { font-size: .75rem; font-weight: 500; color: var(--wt-text-muted); }
.share strong { font-weight: 600; }
.share span { text-align: right; color: var(--wt-text-muted); }
.meter { grid-column: 1 / -1; height: .42rem; background: var(--wt-bg); border-radius: .3rem; }
.meter div { background: var(--tint); height: 100%; min-width: 2px; border-radius: inherit; }
@container (min-width: 53rem) { .shares { grid-template-columns: repeat(2, minmax(0,1fr)); } }
@container (max-width: 23rem) {
  .share { grid-template-columns: minmax(0,1fr) auto; gap: .22rem; }
  .share strong { grid-row: 2; grid-column: 1 / -1; font-weight: 500; color: var(--wt-text-muted); }
  .meter { margin-top: .24rem; }
}
@media (prefers-reduced-motion: no-preference) {
  .strip, .meter div { animation: grow .58s cubic-bezier(.15,.72,.28,1) both; transform-origin: left; }
}
@keyframes grow { from { transform: scaleX(0); } }
</style>
