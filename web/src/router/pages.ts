import { computed, nextTick, shallowRef } from 'vue'
import {
  loadRouteLocation, type RouteLocationNormalized, type RouteLocationNormalizedLoaded, type RouteLocationRaw, type RouteLocationResolved, type Router,
} from 'vue-router'
import { sectionOf, sections } from './sections'

type Page = RouteLocationNormalizedLoaded

const forgetPress = 500
const order = sections.flatMap(({ path, tabs, inside = [] }) => [...tabs.length ? tabs.map(tab => tab.path) : [path], ...inside])
export const stillMotion = matchMedia('(prefers-reduced-motion: reduce)')
export const aimed = shallowRef<RouteLocationResolved>()
export const loading = shallowRef<RouteLocationNormalized>()
export const behind = shallowRef<Page>()
const ahead = shallowRef<Page>()
let router: Router
let latest = 0
let lifted = 0

export const pages = computed(() => {
  const rows = [behind.value, router.currentRoute.value, ahead.value].filter(page => !!page)
  return rows
    .filter((page, index) => rows.findIndex(({ path }) => path === page.path) === index)
    .map((route, index) => ({ route, beside: index > 0 }))
})

export const pageHere = () => document.querySelector<HTMLElement>('.page-here > main')
export const pageBeside = () => document.querySelector<HTMLElement>('.page-beside > main')

const painted = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)))

export async function bringPage(to: RouteLocationRaw) {
  const mine = ++latest
  await painted()
  if (mine !== latest) return
  const page = await loadRouteLocation(router.resolve(to)).catch(() => undefined)
  if (mine !== latest) return
  ahead.value = page
  await nextTick()
}

export function dropPage() {
  latest++
  ahead.value = undefined
  aimed.value = undefined
}

export function aim(to: RouteLocationRaw, { button, metaKey, ctrlKey, shiftKey, altKey }: PointerEvent) {
  if (button || metaKey || ctrlKey || shiftKey || altKey) return
  const target = router.resolve(to)
  const { path, fullPath } = router.currentRoute.value
  if (target.fullPath === fullPath) return
  clearTimeout(lifted)
  aimed.value = target
  if (target.path !== path) void bringPage(to)
}

function belowTabs(page: HTMLElement) {
  const below: Element[] = []
  for (let node = page.querySelector('.wt-section-tabs'); node && node !== page; node = node.parentElement) {
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) below.push(next)
  }
  return below
}

async function arrive(to: Page, from: Page) {
  await nextTick()
  const page = pageHere()
  if (!page) return
  const step = Math.sign(order.indexOf(to.path) - order.indexOf(from.path))
  for (const part of sectionOf(to.path) === sectionOf(from.path) ? belowTabs(page) : [page]) {
    part.animate([{ translate: `${step * 1.75}rem`, opacity: .25 }, { translate: '0px', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)' })
  }
}

export function followPages(instance: Router) {
  router = instance
  window.addEventListener('pointercancel', () => { if (aimed.value) dropPage() })
  window.addEventListener('pointerup', () => {
    clearTimeout(lifted)
    if (aimed.value) lifted = window.setTimeout(dropPage, forgetPress)
  })
  const loaded = (to: RouteLocationNormalized) => { if (loading.value === to) loading.value = undefined }
  router.beforeEach(to => {
    clearTimeout(lifted)
    loading.value = to
  })
  router.onError((_error, to) => loaded(to))
  router.afterEach((to, from, failure) => {
    loaded(to)
    const led = !failure && to.path !== from.path && aimed.value?.path === to.path
    if (!failure || aimed.value) dropPage()
    if (led && !stillMotion.matches) void arrive(to, from)
  })
}
