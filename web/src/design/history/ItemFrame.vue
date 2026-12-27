<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import { ArrowLeft } from '@lucide/vue'

defineProps<{ name: string; back: { to: RouteLocationRaw; label: string } }>()
</script>

<template>
  <header class="item-head wide-top">
    <RouterLink class="back" :to="back.to"><ArrowLeft aria-hidden="true" />{{ back.label }}</RouterLink>
    <slot name="glyph" />
    <div>
      <h1 class="wt-page-title">{{ name }}</h1>
      <p><slot name="facts" /></p>
    </div>
    <div class="item-actions"><slot name="actions" /></div>
  </header>
  <slot />
  <div class="wide-field">
    <div class="item-rows">
      <div class="item-side"><slot name="side" /></div>
      <slot name="list" />
    </div>
  </div>
</template>

<style scoped>
.item-head { container-type: inline-size; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: .35rem .9rem; align-items: center; margin-bottom: 1.2rem; }
.item-head .back { grid-column: 1/-1; display: flex; align-items: center; gap: .4rem; width: fit-content; padding-block: .3rem; font-size: .86rem; font-weight: 600; color: var(--wt-accent); }
.back:hover { text-decoration: underline; }
.item-head :deep(.house-glyph) { width: 3rem; height: 3rem; }
.item-head .wt-page-title { overflow-wrap: anywhere; line-height: 1.2; }
.item-head p { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem; font-size: .9rem; color: var(--wt-text-muted); }
.item-head p :deep(a) { color: var(--wt-accent); }
.item-head p :deep(a:hover) { text-decoration: underline; }
.item-actions { display: flex; gap: .5rem; }
@container (max-width: 38rem) {
  .item-actions:has(> :nth-child(2)) { grid-column: 1/-1; flex-wrap: wrap; margin-top: .35rem; }
  .item-actions:has(> :nth-child(2)) > :deep(*) { flex: 1; min-width: min-content; }
}
@container (max-width: 19rem) {
  .item-actions { grid-column: 1/-1; margin-top: .35rem; }
  .item-actions > :deep(*) { flex: 1; }
}
.item-rows { display: grid; gap: var(--panel-gap); grid-template-columns: minmax(0, 1fr); align-items: start; }
@media (min-width: 1024px) {
  .item-rows:not(:has(.item-side:empty)) { grid-template-columns: minmax(0, 1.85fr) minmax(18rem, 1fr); }
  .item-side { grid-area: 1/2; }
}
.item-side { display: grid; gap: var(--panel-gap); min-width: 0; }
.item-side:empty { display: none; }
</style>
