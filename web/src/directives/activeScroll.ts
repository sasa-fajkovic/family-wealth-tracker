import type { Directive, DirectiveBinding } from 'vue'

/**
 * v-active-scroll
 *
 * Auto-scrolls a horizontally-scrollable container so its active child
 * button (PrimeVue SelectButton: `[aria-pressed="true"]`) is centered
 * within the visible strip.
 *
 * Apply to a `.wt-control-strip` (or any `overflow-x: auto` container)
 * that wraps a SelectButton group:
 *
 *   <div class="wt-control-strip" v-active-scroll>
 *     <SelectButton … />
 *   </div>
 *
 * Behavior:
 *  - On mount: positions the active pill into view without animation.
 *  - On selection change (aria-pressed mutation): smooth-scrolls the
 *    new active pill into view.
 *  - Only scrolls the strip itself; never the document.
 *  - No-op if the strip is wider than its content (nothing to scroll).
 */

const ACTIVE = '[aria-pressed="true"], [aria-selected="true"]'
const FADE = 40

interface StripWatchers {
  mutation: MutationObserver
  resize: ResizeObserver
  onScroll: () => void
}

const watchers = new WeakMap<HTMLElement, StripWatchers>()

function updateFade(strip: HTMLElement): void {
  const max = strip.scrollWidth - strip.clientWidth
  strip.classList.toggle('wt-fade-start', max > 1 && strip.scrollLeft > 1)
  strip.classList.toggle('wt-fade-end', max > 1 && strip.scrollLeft < max - 1)
}

function scrollActiveIntoView(strip: HTMLElement, smooth: boolean, onlyIfHidden = false): void {
  if (strip.scrollWidth <= strip.clientWidth) return
  const active = strip.querySelector<HTMLElement>(ACTIVE)
  if (!active) return
  const stripLeft = strip.getBoundingClientRect().left
  const activeLeft = active.getBoundingClientRect().left - stripLeft + strip.scrollLeft
  const activeRight = activeLeft + active.offsetWidth
  if (onlyIfHidden && activeLeft >= strip.scrollLeft + FADE && activeRight <= strip.scrollLeft + strip.clientWidth - FADE) return
  const target = activeLeft - (strip.clientWidth - active.offsetWidth) / 2
  const max = strip.scrollWidth - strip.clientWidth
  strip.scrollTo({
    left: Math.max(0, Math.min(max, target)),
    behavior: smooth ? 'smooth' : 'auto',
  })
}

export const vActiveScroll: Directive<HTMLElement, void> = {
  mounted(el: HTMLElement, _binding: DirectiveBinding<void>) {
    requestAnimationFrame(() => {
      scrollActiveIntoView(el, false, true)
      updateFade(el)
    })

    const mutation = new MutationObserver(records => {
      const selectionChanged = records.some(record => record.type === 'attributes')
      scrollActiveIntoView(el, selectionChanged, !selectionChanged)
      updateFade(el)
    })
    mutation.observe(el, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-pressed', 'aria-selected'],
    })
    const resize = new ResizeObserver(() => {
      scrollActiveIntoView(el, false, true)
      updateFade(el)
    })
    resize.observe(el)
    if (el.firstElementChild) resize.observe(el.firstElementChild)
    const onScroll = () => updateFade(el)
    el.addEventListener('scroll', onScroll, { passive: true })
    watchers.set(el, { mutation, resize, onScroll })
  },
  unmounted(el: HTMLElement) {
    const current = watchers.get(el)
    if (!current) return
    current.mutation.disconnect()
    current.resize.disconnect()
    el.removeEventListener('scroll', current.onScroll)
    watchers.delete(el)
  },
}
