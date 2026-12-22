<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowUpRight, ChevronDown } from '@lucide/vue'
import Ring from './Ring.vue'
import { formatCompactEur } from '../utils/formatters'
import { formatEur } from '../utils/format'

export interface MixSlice {
  id: string
  label: string
  value: number
  color: string
}

const props = defineProps<{
  slices: MixSlice[]
  title: string
  action?: string
}>()
const emit = defineEmits<{ open: [id: string] }>()
const items = computed(() => props.slices.filter(s => s.value > 0).sort((a, b) => b.value - a.value))
const total = computed(() => items.value.reduce((sum, s) => sum + s.value, 0))
const hover = ref<string>()
const selected = ref<string>()
const extended = ref(false)
const active = computed(() => items.value.find(s => s.id === (hover.value ?? selected.value)))
const visible = computed(() => extended.value ? items.value : items.value.slice(0, 5))
const center = computed(() => active.value ? share(active.value) : formatCompactEur(total.value))

watch(items, () => {
  hover.value = undefined
  selected.value = undefined
  extended.value = false
})

function share(item: MixSlice) {
  const ratio = item.value / total.value * 100
  return ratio < 0.1 ? '<0.1%' : parseFloat(ratio.toFixed(1)) + '%'
}
function select(id: string) {
  if (props.action) {
    emit('open', id)
    return
  }
  selected.value = selected.value === id ? undefined : id
  hover.value = undefined
  if (selected.value && !visible.value.some(item => item.id === id)) extended.value = true
}
function showMore() {
  extended.value = !extended.value
  if (!extended.value && !visible.value.some(item => item.id === selected.value)) selected.value = undefined
}
</script>

<template>
  <div v-if="items.length" class="distribution" @keydown.esc="selected = hover = undefined">
    <div class="distribution-content">
      <Ring :slices="items" :width="13" :active="active?.id" interactive @preview="hover = $event" @select="select">
        <strong>{{ center }}</strong>
        <span>{{ active?.label ?? title }}</span>
      </Ring>
      <div class="distribution-list">
        <button
          v-for="item in visible" :key="item.id" type="button" class="distribution-item"
          :class="{ active: active?.id === item.id }" :style="{ '--hue': item.color }"
          :aria-pressed="action ? undefined : selected === item.id"
          @pointerenter="hover = item.id" @pointerleave="hover = undefined"
          @focus="hover = item.id" @blur="hover = undefined" @click="select(item.id)"
        >
          <i aria-hidden="true" />
          <span>{{ item.label }}</span>
          <strong>{{ formatEur(item.value) }}</strong>
          <small>{{ share(item) }}</small>
          <template v-if="action">
            <ArrowUpRight aria-hidden="true" />
            <span class="sr-only">{{ action }}</span>
          </template>
        </button>
        <button v-if="items.length > 5" type="button" class="mix-more" :aria-expanded="extended" @click="showMore">
          {{ extended ? $t('showLess') : $t('showAll') + ' ' + items.length }}<ChevronDown />
        </button>
      </div>
    </div>
  </div>
  <p v-else class="inventory-empty">{{ $t('noPositiveValuesToShow') }}</p>
</template>

<style scoped>
.distribution { container-type: inline-size; font-variant-numeric: tabular-nums; min-width: 0; }
.distribution-content { display: grid; align-items: center; gap: .75rem; }
.distribution .house-ring { justify-self: center; --diameter: clamp(9rem,37cqi,14.5rem); container-type: inline-size; }
.house-ring strong { white-space: nowrap; letter-spacing: -.035em; font-weight: var(--display-weight); font-size: clamp(1rem,12cqi,1.75rem); line-height: 1.25; }
.house-ring span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; max-width: 96%; color: var(--wt-text-muted); line-height: 1.25; font-size: .79rem; }
.distribution-list { display: grid; min-width: 0; width: 100%; }
.distribution button { background: transparent; padding: .45rem .35rem; border-radius: .55rem; min-height: 2.45rem; color: var(--wt-text); }
.distribution-item { text-align: left; display: grid; align-items: center; column-gap: .55rem; grid-template-columns: .65rem minmax(0,1fr) auto 3.4rem; font-size: .85rem; line-height: 1.35; }
.distribution-item:has(svg) { grid-template-columns: .65rem minmax(0,1fr) auto 3.4rem .95rem; }
.distribution-item i { width: .65rem; height: .65rem; border-radius: 50%; background-color: var(--hue); }
.distribution-item span { overflow-wrap: anywhere; }
.distribution-item strong { font-weight: 600; }
.distribution-item small { color: var(--wt-text-muted); text-align: right; font-size: .8rem; }
.distribution .distribution-item.active,.distribution-item:hover { background: color-mix(in srgb,var(--hue) 12%,var(--wt-surface)); }
.distribution button.mix-more { color: var(--wt-accent); font-weight: 600; font-size: .8rem; display: inline-flex; gap: .3rem; align-items: center; justify-self: center; padding-inline: .7rem; }
.distribution button.mix-more:hover { background: var(--wt-hover); }
.distribution button svg { width: .95rem; height: .95rem; color: var(--wt-accent); }
.mix-more[aria-expanded=true] svg { transform: rotate(180deg); }
@container (min-width: 34rem) {
  .distribution-content { grid-template-columns: auto minmax(0,1fr); gap: 1rem; }
}
@container (max-width: 21rem) {
  .distribution-item,.distribution-item:has(svg) { grid-template-columns: .65rem minmax(0,1fr) auto auto; padding: .45rem .2rem; }
  .distribution-item > span:first-of-type { grid-column: 2 / span 2; }
  .distribution-item svg { grid-area: 1 / 4 / span 2; }
  .distribution-item strong { grid-area: 2 / 2; overflow-wrap: anywhere; }
  .distribution-item small { grid-area: 2 / 3; }
}
</style>