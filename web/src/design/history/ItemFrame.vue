<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import { ArrowLeft } from '@lucide/vue'

defineProps<{ name: string; back: { to: RouteLocationRaw; label: string } }>()
</script>

<template>
  <header class="item-head">
    <RouterLink class="back" :to="back.to"><ArrowLeft aria-hidden="true" />{{ back.label }}</RouterLink>
    <slot name="glyph" />
    <div>
      <h1 class="wt-page-title">{{ name }}</h1>
      <p><slot name="facts" /></p>
    </div>
    <div class="item-actions"><slot name="actions" /></div>
  </header>
  <div class="item-top">
    <section class="wt-card item-card"><slot /></section>
    <div class="item-side"><slot name="side" /></div>
  </div>
</template>

<style scoped>
.item-head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: .35rem .9rem; align-items: center; margin-bottom: var(--panel-gap); }
.item-head .back { grid-column: 1/-1; display: flex; align-items: center; gap: .4rem; width: fit-content; padding-block: .3rem; font-size: .86rem; font-weight: 600; color: var(--wt-accent); }
.back:hover { text-decoration: underline; }
.item-head :deep(.house-glyph) { width: 3rem; height: 3rem; }
.item-head .wt-page-title { overflow-wrap: anywhere; line-height: 1.2; }
.item-head p { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem; font-size: .9rem; color: var(--wt-text-muted); }
.item-head p :deep(a) { color: var(--wt-accent); }
.item-head p :deep(a:hover) { text-decoration: underline; }
.item-actions { display: flex; gap: .5rem; }
@media (max-width: 640px) {
  .item-actions:has(> :nth-child(2)) { grid-column: 1/-1; margin-top: .35rem; }
  .item-actions:has(> :nth-child(2)) > :deep(*) { flex: 1; }
}
.item-top { display: grid; gap: var(--panel-gap); grid-template-columns: minmax(0, 1fr); align-items: start; margin-bottom: var(--panel-gap); }
@media (min-width: 1024px) {
  .item-top:not(:has(.item-side:empty)) { grid-template-columns: minmax(0, 1.85fr) minmax(18rem, 1fr); }
}
.item-card { padding: var(--panel-pad); min-width: 0; }
.item-side { display: grid; gap: var(--panel-gap); min-width: 0; }
.item-side:empty { display: none; }
</style>
