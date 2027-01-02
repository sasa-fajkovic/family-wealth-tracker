<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { Maximize2 } from '@lucide/vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ title: string; to?: RouteLocationRaw; note?: string }>()
const lastWord = computed(() => props.title.lastIndexOf(' ') + 1)
</script>

<template>
  <h2 v-bind="$attrs" tabindex="-1"><RouterLink v-if="to" class="full-link" :to="to">{{ title.slice(0, lastWord) }}<span>{{ title.slice(lastWord) }}<Maximize2 aria-hidden="true" /></span></RouterLink><template v-else>{{ title }}</template></h2>
  <span v-if="note" class="full-note">{{ note }}</span>
</template>

<style>
header:has(> h2 > .full-link) { position: relative; }
h2 > .full-link::after { content: ''; position: absolute; inset: 0; }
h2 > .full-link span { white-space: nowrap; }
h2 > .full-link:hover { color: var(--wt-accent); }
html[data-design] .full-link svg { display: inline-block; width: .9rem; height: .9rem; margin-left: .45rem; vertical-align: -.05em; color: var(--wt-text-muted); }
html[data-design] .full-link:hover svg { color: var(--wt-accent); }
</style>
