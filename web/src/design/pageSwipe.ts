import { onMounted, onUnmounted } from 'vue'
import { loadRouteLocation, useRouter, type RouteLocationRaw } from 'vue-router'

type Step = 1 | -1
interface Drag {
  id: number
  overChart: boolean
  began: number
  x: number
  y: number
  time: number
  speed: number
  distance: number
  page?: HTMLElement
}
interface Turn {
  page: HTMLElement
  step: Step
  offset: number
  arrived: Promise<unknown>
}

const BROWSER_EDGE = 20
const FIRST_MOVE = 10
const phone = matchMedia('(max-width: 949px)')
const still = matchMedia('(prefers-reduced-motion: reduce)')
const root = document.documentElement
const zoomed = () => (visualViewport?.scale ?? 1) > 1.01
const stepOf = (distance: number): Step => distance < 0 ? 1 : -1

function scrollsSideways(target: Element) {
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(node).overflowX)) return true
  }
  return false
}

function turnsPage({ overChart, began, time, speed, distance }: Drag, now: number) {
  if (overChart) return now - began < 300 && Math.abs(distance) > 50
  const flicked = Math.abs(speed) > .3 && now - time < 80
  return flicked ? Math.sign(speed) === Math.sign(distance) : Math.abs(distance) > innerWidth * .3
}

export function usePageSwipe(neighbor: (step: Step) => RouteLocationRaw | undefined) {
  const router = useRouter()
  let drag: Drag | undefined
  let turn: Turn | undefined
  let slide: ViewTransition | undefined
  let settling: Animation | undefined

  function settle(page: HTMLElement, offset: number) {
    page.style.translate = ''
    settling = page.animate([{ translate: `${offset}px` }, { translate: '0px' }], { duration: offset ? 180 : 0, easing: 'ease-out' })
    settling.onfinish = tidy
  }

  function tidy() {
    if (!drag?.page && !slide) delete root.dataset.swipe
  }

  function start(event: PointerEvent) {
    if (!event.isPrimary) return cancel()
    const { clientX: x, clientY: y, timeStamp: time } = event
    const target = event.target as Element
    if (event.pointerType !== 'touch' || !phone.matches || zoomed() || turn || x < BROWSER_EDGE || x > innerWidth - BROWSER_EDGE
      || !target.closest('main, .house-dock') || target.matches(':is(input, textarea):focus') || scrollsSideways(target)) return
    drag = { id: event.pointerId, overChart: !!target.closest('[role=slider], [type=range]'), began: time, x, y, time, speed: 0, distance: 0 }
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== drag?.id) return
    if (!drag.page) return begin(drag, event)
    const elapsed = Math.max(1, event.timeStamp - drag.time)
    const distance = event.clientX - drag.x
    drag.speed = (distance - drag.distance) / elapsed * .6 + drag.speed * .4
    drag.time = event.timeStamp
    drag.distance = distance
    drag.page.style.translate = `${offsetOf(drag)}px`
  }

  function begin(first: Drag, event: PointerEvent) {
    const across = event.clientX - first.x
    const along = Math.abs(event.clientY - first.y)
    if (Math.max(Math.abs(across), along) < FIRST_MOVE) return
    const page = document.querySelector('main')
    if (!page || Math.abs(across) < along * 1.2) {
      drag = undefined
      return
    }
    const to = neighbor(stepOf(across))
    if (to) loadRouteLocation(router.resolve(to)).catch(() => {})
    settling?.cancel()
    root.dataset.swipe = ''
    first.page = page
    first.x = event.clientX
    first.time = event.timeStamp
  }

  function offsetOf({ overChart, distance }: Drag) {
    if (overChart || still.matches) return 0
    return neighbor(stepOf(distance)) ? distance : distance / 4
  }

  function end(event: PointerEvent) {
    if (event.pointerId !== drag?.id) return
    const to = turnsPage(drag, event.timeStamp) && neighbor(stepOf(drag.distance))
    if (!to || !drag.page) return cancel()
    void go(to, drag.page, stepOf(drag.distance), offsetOf(drag))
    drag = undefined
  }

  function cancel() {
    const last = drag
    drag = undefined
    if (last?.page) settle(last.page, offsetOf(last))
  }

  async function go(to: RouteLocationRaw, page: HTMLElement, step: Step, offset: number) {
    const current = turn = { page, step, offset, arrived: router.push(to).catch(() => {}) }
    const comeBack = () => {
      settle(page, current.offset)
      current.offset = 0
    }
    const waiting = setTimeout(comeBack, 150)
    await current.arrived
    clearTimeout(waiting)
    turn = undefined
    if (page.isConnected) comeBack()
    else tidy()
  }

  const stopSliding = router.beforeResolve(() => {
    if (!turn || still.matches || !('startViewTransition' in document)) return
    const { page, step, offset, arrived } = turn
    root.dataset.swipe = ''
    root.style.setProperty('--swipe', `${step * innerWidth + offset}px`)
    return new Promise<void>(resolve => {
      const next = slide = document.startViewTransition(async () => {
        page.style.translate = ''
        resolve()
        await arrived
      })
      next.ready.catch(() => {})
      void next.finished.finally(() => {
        if (slide !== next) return
        slide = undefined
        tidy()
      })
    })
  })

  const markZoom = () => root.toggleAttribute('data-zoomed', zoomed())
  const listeners = { pointerdown: start, pointermove: move, pointerup: end, pointercancel: cancel }
  onMounted(() => {
    for (const [name, listener] of Object.entries(listeners)) window.addEventListener(name, listener as EventListener)
    visualViewport?.addEventListener('resize', markZoom)
  })
  onUnmounted(() => {
    stopSliding()
    for (const [name, listener] of Object.entries(listeners)) window.removeEventListener(name, listener as EventListener)
    visualViewport?.removeEventListener('resize', markZoom)
  })
}
