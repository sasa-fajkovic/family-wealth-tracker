<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSize } from '../size'
import { chartEdge, type Cover } from './wide'

const props = defineProps<{ charted: boolean }>()
const [top, figures, tools] = [ref<HTMLElement>(), ref<HTMLElement>(), ref<HTMLElement>()]
const [topSize, figuresSize, toolsSize] = [top, figures, tools].map(useSize)
const laid = computed(() => topSize.value.width >= 950 && props.charted)
const covers = computed((): Cover[] | undefined => {
  if (!laid.value) return
  const { width } = topSize.value
  const edge = chartEdge(width)
  return [
    { from: 0, to: edge + figuresSize.value.width, bottom: figuresSize.value.height },
    ...toolsSize.value.width ? [{ from: width - edge - toolsSize.value.width, to: width, bottom: toolsSize.value.height }] : [],
  ]
})
</script>

<template>
  <div ref="top" class="chart-top" :class="{ laid }">
    <header class="wealth-head" :class="{ laid }">
      <div ref="figures"><slot name="figures" /></div>
      <div ref="tools" class="wealth-tools"><slot name="tools" /></div>
    </header>
    <slot :covers="covers" />
  </div>
</template>

<style scoped>
.chart-top { position: relative; }
.wealth-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .5rem 1.25rem; align-items: start; margin: 0 var(--page-inset) .75rem; }
.wealth-head > * { min-width: 0; }
.wealth-tools { display: flex; flex-wrap: wrap; gap: .5rem; justify-content: flex-end; }
.wealth-tools :deep(.wt-soft-select) { padding: 2px; border: 1px solid var(--wt-surface-border); border-radius: calc(var(--wt-radius) + 3px); background: var(--wt-surface); }
.wealth-tools :deep(.wt-soft-select .p-togglebutton) { min-height: 2.5rem; }
.wealth-tools :deep(.p-select) { min-width: 0; min-height: 2.75rem; border-color: var(--wt-surface-border); }
.wealth-tools :deep(.p-select:hover) { border-color: var(--wt-field-border); }
.wealth-tools :deep(.p-select-label) { display: flex; align-items: center; gap: .45rem; padding-inline: .8rem .2rem; font-size: .865rem; font-weight: 560; }
.wealth-tools :deep(.p-select-label span) { overflow: hidden; text-overflow: ellipsis; }
.wealth-tools :deep(.p-select-dropdown) { width: 1.9rem; }
.wealth-head.laid { position: absolute; z-index: 1; inset: 0 0 auto; margin-bottom: 0; pointer-events: none; }
.wealth-head.laid > :first-child { justify-self: start; }
.laid :deep(:is(button, a, .p-select)) { pointer-events: auto; }
@media (max-width: 949px) {
  .wealth-head { grid-template-columns: minmax(0, 1fr); }
  .wealth-tools { justify-content: flex-start; }
}
@media (max-width: 640px) {
  .wealth-tools > :deep(.p-select) { flex: 1 1 7rem; }
  .wealth-tools :deep(.p-select-label) { padding-inline: .65rem 0; font-size: .82rem; }
  .wealth-tools :deep(.p-select-dropdown) { width: 1.5rem; }
}
</style>
