<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Chart as ChartJS } from 'chart.js'
import { resizeChart } from '../../utils/resizeChart'

const props = defineProps<{
  title?: string
  subtitle?: string
  /** Tailwind classes applied to the body wrapper (where the chart slot lives). */
  bodyClass?: string
  /** Disable the click-to-expand behaviour (e.g. for non-chart cards). */
  disableExpand?: boolean
}>()

const expanded = ref(false)
const container = ref<HTMLElement | null>(null)
let resizeObserver: ResizeObserver | undefined
let resizeFrame = 0
let observedSize: { width: number; height: number } | null = null

onMounted(() => {
  if (!container.value) return
  resizeObserver = new ResizeObserver(entries => {
    const rect = entries[0]?.contentRect
    if (!rect) return
    const width = Math.round(rect.width)
    const height = Math.round(rect.height)
    if (width <= 0 || height <= 0) {
      cancelAnimationFrame(resizeFrame)
      observedSize = null
      return
    }
    const previous = observedSize
    observedSize = { width, height }
    if (previous && previous.width === width && previous.height === height) return
    cancelAnimationFrame(resizeFrame)
    resizeFrame = requestAnimationFrame(() => {
      container.value?.querySelectorAll('canvas').forEach(canvas => {
        const chart = ChartJS.getChart(canvas)
        if (canvas.isConnected && canvas.getClientRects().length > 0 && chart?.attached) resizeChart(chart)
      })
    })
  })
  resizeObserver.observe(container.value)
})

const containerClass = computed(() => {
  if (expanded.value) {
    return 'fixed inset-0 z-[1000] wt-chart-fullscreen flex flex-col p-4 sm:p-6 overflow-auto'
  }
  return 'min-w-0'
})

const bodyWrapperClass = computed(() => {
  if (expanded.value) return 'flex-1 min-h-0 flex flex-col'
  return ''
})

function open() {
  if (props.disableExpand) return
  expanded.value = true
}
function close() {
  expanded.value = false
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}

watch(expanded, async (v) => {
  if (v) {
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
  } else {
    document.body.style.overflow = ''
    window.removeEventListener('keydown', onKey)
  }
  await nextTick()
  // Tell Chart.js (responsive: true) to recompute size after layout change.
  window.dispatchEvent(new Event('resize'))
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  cancelAnimationFrame(resizeFrame)
  document.body.style.overflow = ''
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div ref="container" class="wt-chart-card" :class="containerClass">
    <div class="wt-chart-heading">
      <div class="wt-chart-caption">
        <component
          :is="props.disableExpand ? 'div' : 'button'"
          v-if="title || subtitle || $slots.title"
          :type="props.disableExpand ? undefined : 'button'"
          :class="[
            'min-w-0 text-left w-full bg-transparent border-0 p-0 m-0',
            !props.disableExpand && 'wt-chart-title group cursor-pointer rounded',
          ]"
          @click="open"
        >
          <slot name="title">
            <div class="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-zinc-100">
              <span class="wt-chart-name">{{ title }}</span>
              <i v-if="!props.disableExpand" aria-hidden="true" class="pi pi-window-maximize text-xs text-[color:var(--wt-accent)] invisible group-hover:visible group-focus-visible:visible" />
            </div>
            <div v-if="subtitle" class="text-xs text-gray-500 dark:text-zinc-400 break-words">{{ subtitle }}</div>
          </slot>
        </component>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <slot name="actions" />
        <button
          v-if="expanded"
          type="button"
          class="wt-touch-target rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          :aria-label="$t('closeFullscreen')"
          @click="close"
        >
          <i class="pi pi-times" />
        </button>
      </div>
    </div>

    <div :class="[bodyWrapperClass, props.bodyClass]">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.wt-chart-heading { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: .5rem; margin-bottom: .5rem; }
.wt-chart-caption { min-width: 10rem; flex: 1; }
.wt-chart-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.wt-chart-fullscreen { border: 0; border-radius: 0; background: var(--wt-surface); }
.wt-chart-card :deep(canvas) {
  max-width: 100%;
}

/* When expanded, force inner fixed-height chart wrappers to fill the screen. */
.fixed :deep(.wt-chart-plot),.fixed :deep([class*="h-["]) {
  height: 100% !important;
}
</style>
