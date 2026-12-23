<script setup lang="ts">
export interface Figure { label: string; value: string; extra?: string; tone?: 'up' | 'down' }
defineProps<{ items: Figure[] }>()
</script>

<template>
  <dl class="figures">
    <div v-for="item in items" :key="item.label">
      <dt>{{ item.label }}</dt>
      <dd :class="item.tone">{{ item.value }} <small v-if="item.extra">{{ item.extra }}</small></dd>
    </div>
  </dl>
</template>

<style scoped>
.figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: .55rem; margin-bottom: 1rem; }
.figures > div { display: grid; grid-template-rows: subgrid; grid-row: span 2; row-gap: .28rem; min-width: 0; padding: .8rem 1rem; border-radius: var(--wt-radius); background: var(--wt-hover); }
.figures > div:first-child { background: var(--wt-selected); }
dt { font-size: .82rem; font-weight: 500; line-height: 1.4; color: var(--wt-text-muted); }
dd { font: var(--display-weight) clamp(1.2rem, 1.9vw, 1.6rem)/1.2 var(--type); font-variant-numeric: tabular-nums; letter-spacing: -.03em; overflow-wrap: anywhere; }
dd small { font-size: .9rem; font-weight: 600; letter-spacing: 0; white-space: nowrap; }
dd:not(.up, .down) small { font-weight: 500; color: var(--wt-text-muted); }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
@media (max-width: 640px) {
  .figures { grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); }
  .figures > div { padding: .7rem; }
  .figures > :last-child:nth-child(odd) { grid-column: 1/-1; }
  dt { font-size: .78rem; }
  dd { font-size: 1.12rem; }
  dd small { display: block; font-size: .82rem; white-space: normal; }
}
</style>
