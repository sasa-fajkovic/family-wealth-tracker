<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSize } from '../size'
import { pageInset, type Cover } from '../wealth/wide'

export interface Figure { label: string; value: string; extra?: string; tone?: 'up' | 'down' }
defineProps<{ items: Figure[] }>()
const top = ref<HTMLElement>()
const list = ref<HTMLElement>()
const [topSize, listSize] = [useSize(top), useSize(list)]
const laid = computed(() => topSize.value.width >= 950)
const covers = computed((): Cover[] => laid.value ? [{ from: 0, to: pageInset(topSize.value.width) + listSize.value.width, bottom: listSize.value.height }] : [])
</script>

<template>
  <div ref="top" class="figures-top" :class="{ laid }">
    <dl ref="list" class="figures">
      <div v-for="item in items" :key="item.label">
        <dt>{{ item.label }}</dt>
        <dd :class="item.tone">{{ item.value }} <small v-if="item.extra">{{ item.extra }}</small></dd>
      </div>
    </dl>
    <slot :covers="covers" />
  </div>
</template>

<style scoped>
.figures-top { position: relative; }
.laid:has(.wide-chart) > .figures { position: absolute; z-index: 1; top: 0; left: 0; width: max-content; max-width: 60%; pointer-events: none; }
.figures { display: flex; flex-wrap: wrap; gap: .1rem 1.4rem; margin: 0 var(--page-inset) .75rem; color: var(--wt-text-muted); font-size: .88rem; line-height: 1.5; }
.figures > :first-child { flex: 1 0 100%; color: var(--wt-text); }
.figures > :not(:first-child) { display: flex; flex-wrap: wrap; column-gap: .4rem; }
dd { font-weight: 640; font-variant-numeric: tabular-nums; }
dd:not(.up, .down) { color: var(--wt-text); }
dd small { font-size: inherit; font-weight: 500; white-space: nowrap; }
dd:not(.up, .down) small { color: var(--wt-text-muted); }
:first-child > dt { font-size: clamp(1.05rem, 1.35vw, 1.22rem); font-weight: 660; line-height: 1.35; letter-spacing: -.025em; }
:first-child > dd { font-size: clamp(2rem, 3.6vw, 3.1rem); font-weight: 690; letter-spacing: -.055em; line-height: 1.12; overflow-wrap: anywhere; }
.up { color: var(--wt-positive); }
.down { color: var(--wt-danger); }
</style>
