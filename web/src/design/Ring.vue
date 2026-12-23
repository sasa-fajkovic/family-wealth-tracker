<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  slices: { id?: string; value: number; color: string; label: string }[]
  width?: number
  active?: string
  interactive?: boolean
}>()
const emit = defineEmits<{ preview: [id?: string]; select: [id: string] }>()
const total = computed(() => props.slices.reduce((sum, s) => sum + Math.max(0, s.value), 0))
const arcs = computed(() => {
  let progress = 0
  const showing = props.slices.filter(s => s.value > 0)
  return showing.map(s => {
    const length = 100 * s.value / total.value
    const start = progress
    progress += length
    const gap = showing.length > 1 ? Math.min(.9,length * .14) : 0
    return { ...s, start, length: length - gap }
  })
})
function preview(event: PointerEvent, id?: string) {
  if (props.interactive && event.pointerType !== 'touch') emit('preview', id)
}
const current = computed(() => arcs.value.find(arc => arc.id && arc.id === props.active)?.id)
</script>
<template>
  <div class="house-ring">
    <svg viewBox="0 0 120 120" aria-hidden="true" :class="{ interactive }" @pointerleave="$emit('preview')">
      <g fill="none" :stroke-width="width ?? 12" transform="rotate(-90 60 60)">
        <circle v-if="!total" cx="60" cy="60" r="50" stroke="var(--wt-surface-border)" />
        <circle v-for="arc in arcs" :key="arc.id ?? arc.label" cx="60" cy="60" r="50" :stroke="arc.color" pathLength="100"
          :style="{ '--span': arc.length * 8 + 'ms', '--delay': arc.start * 8 + 'ms' }"
          :stroke-dasharray="arc.length + ' ' + (100 - arc.length)" :stroke-dashoffset="-arc.start"
          :class="{ dimmed: current && current !== arc.id, current: current && current === arc.id }"
          @pointerenter="preview($event, arc.id)" @click="interactive && arc.id && $emit('select', arc.id)" />
      </g>
    </svg>
    <div><slot /></div>
  </div>
</template>

<style scoped>
.house-ring { position: relative; flex: none; width: var(--diameter, 9.5rem); aspect-ratio: 1; }
.house-ring svg { display: block; width: 100%; height: auto; }
.interactive circle { cursor: pointer; transition: opacity .16s, stroke-width .16s; }
.interactive circle.dimmed { opacity: .38; }
.interactive circle.current { stroke-width: 17; }
.house-ring div { pointer-events: none; position: absolute; inset: 14%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
</style>
