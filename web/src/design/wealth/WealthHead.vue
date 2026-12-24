<script setup lang="ts">
defineProps<{ label: string; amount: string }>()
</script>

<template>
  <header class="wealth-head">
    <div>
      <h2>{{ label }}</h2>
      <strong class="wealth-amount">{{ amount }}</strong>
      <p class="wealth-line"><slot /></p>
    </div>
    <div class="wealth-tools"><slot name="tools" /></div>
  </header>
</template>

<style scoped>
.wealth-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .5rem 1.25rem; align-items: start; margin: 0 var(--page-inset) .75rem; }
.wealth-head > div { min-width: 0; }
h2 { font-size: clamp(1.05rem, 1.35vw, 1.22rem); font-weight: 660; line-height: 1.35; letter-spacing: -.025em; }
.wealth-amount { display: block; font-size: clamp(2rem, 3.6vw, 3.1rem); font-weight: 690; letter-spacing: -.055em; line-height: 1.12; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.wealth-line { min-height: 1.4rem; margin-top: .25rem; color: var(--wt-text-muted); font-size: .88rem; line-height: 1.4rem; }
.wealth-line :deep(.chip) { margin-left: .6rem; }
.wealth-tools { display: flex; flex-wrap: wrap; gap: .5rem; justify-content: flex-end; }
.wealth-tools :deep(.wt-soft-select) { padding: 2px; border: 1px solid var(--wt-surface-border); border-radius: calc(var(--wt-radius) + 3px); background: var(--wt-surface); }
.wealth-tools :deep(.wt-soft-select .p-togglebutton) { min-height: 2.5rem; }
.wealth-tools :deep(.p-select) { min-width: 0; min-height: 2.75rem; border-color: var(--wt-surface-border); }
.wealth-tools :deep(.p-select:hover) { border-color: var(--wt-field-border); }
.wealth-tools :deep(.p-select-label) { display: flex; align-items: center; gap: .45rem; padding-inline: .8rem .2rem; font-size: .865rem; font-weight: 560; }
.wealth-tools :deep(.p-select-label span) { overflow: hidden; text-overflow: ellipsis; }
.wealth-tools :deep(.p-select-dropdown) { width: 1.9rem; }
.wealth-tools :deep(.wt-visibility) { padding: .5rem .8rem; border: 1px solid var(--wt-surface-border); border-radius: var(--wt-radius); background: var(--wt-surface); }
.wealth-tools :deep(.wt-visibility[aria-pressed=true]) { color: var(--wt-accent); border-color: var(--wt-accent); background: var(--wt-selected); }
@media (max-width: 949px) {
  .wealth-head { grid-template-columns: minmax(0, 1fr); }
  .wealth-tools { justify-content: flex-start; }
}
@media (max-width: 640px) {
  .wealth-tools > :deep(.p-select) { flex: 1 1 7rem; }
  .wealth-tools :deep(.p-select-label) { padding-inline: .65rem 0; font-size: .82rem; }
  .wealth-tools :deep(.p-select-dropdown) { width: 1.5rem; }
  .wealth-tools :deep(.visibility-label) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .wealth-tools :deep(.wt-visibility) { width: 2.75rem; justify-content: center; }
}
</style>
