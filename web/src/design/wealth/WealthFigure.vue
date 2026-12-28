<script setup lang="ts">
import type { Tone } from './wide'

defineProps<{ label: string; amount: string; tone?: Tone }>()
</script>

<template>
  <div class="wealth-figure">
    <h2><i v-if="tone" :class="tone" aria-hidden="true" />{{ label }}</h2>
    <strong class="wealth-amount">{{ amount }}</strong>
    <p class="wealth-line"><slot /></p>
  </div>
</template>

<style scoped>
.wealth-figure { min-width: 0; }
h2 { font-size: clamp(1.05rem, 1.35vw, 1.22rem); font-weight: 660; line-height: 1.35; letter-spacing: -.025em; }
h2 i { display: inline-block; width: .7rem; height: .7rem; margin-right: .5rem; border-radius: 50%; background: var(--chart-main); }
h2 .out { background: var(--chart-out); }
h2 .fund { background: var(--chart-fund); }
h2 .blue { background: var(--chart-blue); }
.wealth-amount { display: block; font-size: clamp(2rem, 3.6vw, 3.1rem); font-weight: 690; letter-spacing: -.055em; line-height: 1.12; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.wealth-line { min-height: 1.4rem; margin-top: .25rem; color: var(--wt-text-muted); font-size: .88rem; line-height: 1.4rem; }
.wealth-line :deep(.wealth-missing) { padding-block: .8rem; text-decoration: underline; text-underline-offset: .18em; }
.wealth-line :deep(.chip) { margin-left: .6rem; }
</style>
