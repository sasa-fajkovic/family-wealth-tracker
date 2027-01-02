<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, X } from '@lucide/vue'
import { useFullCard } from '../../composables/useFullCard'
import { tr } from '../../i18n'
import { goToElement } from '../../utils/reveal'

const props = defineProps<{ name: string; page: string; note?: string }>()
const route = useRoute()
const router = useRouter()
const card = useFullCard()
const root = ref<HTMLElement>()
const full = computed(() => card.value === props.name)
const to = computed(() => ({ query: { ...route.query, card: props.name } }))
const origin = computed(() => {
  const before: unknown = full.value && route.fullPath && history.state?.back
  const page = typeof before === 'string' ? router.resolve(before) : undefined
  return page && !page.query.card && [route.path, '/'].includes(page.path) ? page.path : undefined
})
let replaced = false

function leave() {
  if (origin.value) return router.back()
  replaced = true
  void router.replace({ query: { ...route.query, card: undefined } })
}
function keys({ key, target }: KeyboardEvent) {
  if (key !== 'Escape' || !full.value || document.querySelector('.p-dialog-mask, .p-menu')) return
  if (!(target instanceof HTMLInputElement)) leave()
}
watch(full, async now => {
  await nextTick()
  if (now) return root.value?.focus({ preventScroll: true })
  const link = root.value?.querySelector<HTMLElement>('.full-link')
  if (replaced && link) await goToElement(link.closest('section')!, { focus: link })
  else link?.focus({ preventScroll: true })
  replaced = false
})
onMounted(() => window.addEventListener('keydown', keys))
onUnmounted(() => window.removeEventListener('keydown', keys))
</script>

<template>
  <div v-if="full || !card" ref="root" :class="full ? 'full-card' : 'card-place'" :tabindex="full ? -1 : undefined">
    <div v-if="full" class="full-top">
      <button type="button" class="full-back" @click="leave"><ArrowLeft aria-hidden="true" />{{ origin === '/' ? tr('home') : page }}</button>
      <span>{{ note }}</span>
      <button type="button" class="full-close" :aria-label="tr('close')" :title="tr('close')" @click="leave"><X aria-hidden="true" /></button>
    </div>
    <slot :full="full" :to="full ? undefined : to" :shown="full ? note : undefined" />
  </div>
</template>

<style>
.card-place { display: contents; }
html[data-design] .house-shell:has(.full-card) { --wt-bottom-bar: env(safe-area-inset-bottom, 0px); }
.house-shell:has(.full-card) > :is(.house-nav, .house-dock) { display: none; }
html[data-design] .wide-page:has(.full-card) > .wt-page-inner { padding-block: 0; }
.wide-page .wide-field:has(.full-card) { display: block; padding: 0 0 calc(var(--wt-bottom-bar) + 1.5rem); background: none; }
.full-card { animation: full-open .22s cubic-bezier(.2,.8,.3,1) backwards; }
.full-card:focus { outline: none; }
.full-top { position: sticky; z-index: 4; top: 0; height: var(--nav-height); }
.full-card > .wt-card > header { position: sticky; z-index: 3; top: var(--nav-height); margin-bottom: -2px; padding-block: .7rem .5rem; border-bottom: 1px solid var(--wt-surface-border); }
.full-card > .wt-card > header::before { content: ''; position: absolute; z-index: -1; background: var(--wt-surface); }
.full-card > .wt-card > header + :is(.plan-search, .own-mix) { margin-top: .9rem; }
.full-card > .wt-card > header h2 { font-size: min(1.35rem, 5.5vw); }
@media (max-width: 949px) {
  body:has(.full-card) { background: var(--wt-surface); }
  html:has(.full-card) { scroll-padding-top: 8.5rem; }
  .full-top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-inline: var(--page-inset); border-bottom: 1px solid var(--wt-surface-border); background: var(--wt-surface); }
  .full-top > span { min-width: 0; color: var(--wt-text-muted); font-size: 1rem; font-weight: 570; text-align: right; overflow-wrap: anywhere; line-height: 1.25; }
  .full-back { display: flex; flex: none; align-items: center; gap: .5rem; min-height: 2.9rem; padding: 0 1.35rem 0 1.05rem; border-radius: 2rem; background: var(--wt-accent); color: var(--wt-bg); font-size: 1.06rem; font-weight: 650; }
  .full-back:hover { background: color-mix(in srgb, var(--wt-accent) 86%, var(--wt-surface)); }
  html[data-design] .full-back svg { width: 1.35rem; height: 1.35rem; stroke-width: 2.4; }
  :is(.full-close, .full-note) { display: none; }
  html[data-design] .full-card > .wt-card { border: 0; border-radius: 0; background: none; box-shadow: none; padding: 0 var(--page-inset) 1.5rem; }
  .full-card > .wt-card > header::before { inset: -2px -1rem 0; }
}
@media (min-width: 950px) {
  body:has(.full-card) { background: var(--field); }
  html:has(.full-card) { scroll-padding-top: 6rem; }
  .house-shell:has(.full-card) { --nav-height: 1.5rem; }
  .full-top { background: var(--field); }
  .full-top::after { content: ''; position: absolute; inset: 100% var(--page-inset) auto; height: var(--card-radius); border: 1px solid var(--wt-surface-border); border-bottom: 0; border-radius: var(--card-radius) var(--card-radius) 0 0; box-shadow: 0 0 0 1rem var(--field); clip-path: inset(0); pointer-events: none; }
  .full-top > :is(.full-back, span) { display: none; }
  .full-close { position: absolute; z-index: 1; top: calc(100% + .85rem); right: calc(var(--page-inset) + .9rem); display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 50%; color: var(--wt-text); }
  .full-close:hover { background: var(--wt-hover); }
  html[data-design] .full-close svg { width: 1.5rem; height: 1.5rem; stroke-width: 2.2; }
  .full-note:not(:has(+ .help-mark)) { margin-right: auto; }
  .full-note { color: var(--wt-text-muted); font-size: 1rem; font-weight: 500; }
  html[data-design] .full-card > .wt-card { margin-inline: var(--page-inset); padding-block: 0 1rem; overflow: clip; }
  html[data-design] .full-card > .wt-card > header { align-items: center; min-height: 4.4rem; padding-right: 3rem; }
  .full-card > .wt-card > header::before { inset: 0 -2rem; }
  .full-card .plan-section h2 { flex: none; }
}
@keyframes full-open { from { opacity: .2; transform: scale(.985); } }
@media (prefers-reduced-motion: reduce) { .full-card { animation: none; } }
</style>
