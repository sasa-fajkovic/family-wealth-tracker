<script lang="ts">
import { shallowRef } from 'vue'

const shown = shallowRef<string>()
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { CircleQuestionMark } from '@lucide/vue'

defineProps<{ text: string; about: string }>()
const id = useId()
const mark = ref<HTMLElement>()
const bubble = ref<HTMLElement>()
const open = computed(() => shown.value === id)
const edge = 8
let pinned = false
let listening: AbortController | undefined

function show() {
  shown.value = id
}
function close() {
  if (open.value) shown.value = undefined
}
function press() {
  if (pinned) return close()
  pinned = true
  show()
}
function enter(event: PointerEvent) {
  if (event.pointerType === 'mouse') show()
}
function leave() {
  if (!pinned) close()
}
function place() {
  const { left, top, bottom, width } = mark.value!.getBoundingClientRect()
  const { offsetWidth, offsetHeight, style } = bubble.value!
  const below = bottom + edge + offsetHeight < window.innerHeight
  style.left = Math.max(edge, Math.min(left + width / 2 - offsetWidth / 2, window.innerWidth - offsetWidth - edge)) + 'px'
  style.top = (below ? bottom + edge : top - edge - offsetHeight) + 'px'
}
function listen({ signal }: AbortController) {
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopImmediatePropagation()
    close()
  }, { capture: true, signal })
  window.addEventListener('pointerdown', ({ target }) => {
    if (![mark, bubble].some(({ value }) => value!.contains(target as Node))) close()
  }, { capture: true, signal })
  window.addEventListener('scroll', close, { capture: true, signal })
  window.addEventListener('resize', close, { signal })
}

watch(open, visible => {
  listening?.abort()
  if (visible) {
    bubble.value!.showPopover()
    place()
    listening = new AbortController()
    listen(listening)
  } else {
    pinned = false
    bubble.value?.hidePopover()
  }
}, { flush: 'post' })
onBeforeUnmount(() => {
  listening?.abort()
  close()
})
</script>

<template>
  <button ref="mark" type="button" tabindex="-1" class="help-mark" :aria-label="$t('helpWith', { name: about.replace(/ \(.*\)$/, '') })" :aria-expanded="open" :aria-describedby="open ? id : undefined"
    @pointerenter="enter" @pointerleave="leave" @click.stop="press" @blur="close">
    <CircleQuestionMark aria-hidden="true" />
  </button>
  <span :id="id" ref="bubble" popover="manual" role="tooltip" class="help-text">{{ open ? text : '' }}</span>
</template>

<style>
.help-mark { position: relative; flex: none; display: inline-grid; place-items: center; width: 1rem; height: 1rem; border-radius: 50%; color: var(--wt-text-muted); cursor: help; pointer-events: auto; }
.help-mark::after { content: ''; position: absolute; inset: -.55rem; }
.help-mark:is(:hover, [aria-expanded=true]) { color: var(--wt-accent); }
html[data-design] .help-mark svg { width: .95rem; height: .95rem; }
.help-text { position: fixed; inset: auto; margin: 0; width: max-content; max-width: min(19rem, calc(100vw - 1rem)); padding: .55rem .75rem; border: 1px solid color-mix(in srgb, var(--wt-text-muted) 32%, var(--wt-surface)); border-radius: .75rem; background: var(--wt-surface); color: var(--wt-text); box-shadow: 0 .5rem 1.8rem rgb(0 0 0 / .12); font-size: .86rem; font-weight: 450; line-height: 1.45; letter-spacing: normal; text-align: left; white-space: normal; pointer-events: auto; }
</style>
