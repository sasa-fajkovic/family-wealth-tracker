<script setup lang="ts">
import { formatEur } from '../utils/format'

defineProps<{ items: { label: string; amount: number | null }[] }>()
</script>

<template>
  <div class="summary-metrics">
    <dl class="highlights">
      <div v-for="item in items" :key="item.label">
        <dt>{{ item.label }}</dt>
        <dd>{{ formatEur(item.amount) }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.summary-metrics { container-type: inline-size; min-width: 0; }
.highlights { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .55rem; }
.highlights > div { background: var(--wt-hover); padding: .8rem clamp(.52rem,1.8cqi,1rem); border-radius: var(--wt-radius); display: grid; align-content: space-between; gap: .28rem; min-width: 0; }
.highlights > div:first-child { background: var(--garden); }
.highlights dt { font-weight: 500; font-size: .82rem; color: var(--wt-text-muted); line-height: 1.4; }
.highlights dd { font: var(--display-weight) clamp(1rem,3.35cqi,1.65rem)/1.2 var(--type); font-variant-numeric: tabular-nums; letter-spacing: -.03em; overflow-wrap: anywhere; }
@container (max-width: 36rem) {
  .highlights > div { padding: .65rem; }
  .highlights dt { font-size: .765rem; }
}
@container (max-width: 32rem) {
  .highlights { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .highlights > div:last-child { grid-column: 1/-1; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; padding-block: .3rem; background: transparent; }
  .highlights dd { font-size: clamp(.9rem,5.25cqi,1.25rem); }
}
@container (max-width: 18rem) {
  .highlights { grid-template-columns: minmax(0,1fr); gap: .25rem; }
  .highlights > div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding-block: .45rem; }
}
</style>
