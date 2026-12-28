import { nextTick, onMounted, onUnmounted } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { behind, bringPage, dropPage, pageBeside, pageHere, stillMotion } from '../router/pages'

type Step = 1 | -1
interface Drag {
  overChart: boolean
  began: number
  x: number
  y: number
  time: number
  speed: number
  distance: number
  step?: Step
  moving?: boolean
}

const BROWSER_EDGE = 20
const FIRST_MOVE = 10
const phone = matchMedia('(max-width: 949px)')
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
  let turn: { step: Step; offset: number } | undefined
  let finish: (() => void) | undefined

  function place(offset: number, step: Step) {
    const here = pageHere()
    const beside = pageBeside()
    if (here) here.style.translate = `${offset}px`
    if (beside) beside.style.translate = `${offset + step * innerWidth}px`
  }

  function slide(offset: number, step: Step, end: number, done: () => void) {
    const options: KeyframeAnimationOptions = { duration: offset === end ? 0 : 200, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' }
    const moves = [pageHere(), pageBeside()].map((page, index) => {
      const start = index * step * innerWidth
      page?.style.removeProperty('translate')
      return page?.animate([{ translate: `${start + offset}px` }, { translate: `${start + end}px` }], options)
    })
    finish = () => {
      finish = undefined
      for (const move of moves) move?.cancel()
      done()
    }
    moves[0]!.onfinish = () => finish?.()
  }

  function rest() {
    dropPage()
    delete root.dataset.swipe
  }

  function goBack(offset: number, step: Step) {
    slide(offset, step, 0, rest)
  }

  async function land() {
    behind.value = undefined
    delete root.dataset.swipe
    await nextTick()
    window.scrollTo({ top: 0 })
  }

  function start({ touches, target, timeStamp: time }: TouchEvent) {
    cancel()
    finish?.()
    const { clientX: x, clientY: y } = touches[0]
    if (touches.length > 1 || !phone.matches || zoomed() || turn || x < BROWSER_EDGE || x > innerWidth - BROWSER_EDGE) return
    if (document.querySelector('.full-card') || !(target instanceof Element) || !target.closest('.page-here, .house-dock') || target.matches(':is(input, textarea):focus') || scrollsSideways(target)) return
    drag = { overChart: !!target.closest('[role=slider], [type=range]'), began: time, x, y, time, speed: 0, distance: 0 }
  }

  function move({ touches: [touch], timeStamp }: TouchEvent) {
    if (!drag) return
    if (!drag.moving) return begin(drag, touch, timeStamp)
    const elapsed = Math.max(1, timeStamp - drag.time)
    const distance = touch.clientX - drag.x
    drag.speed = (distance - drag.distance) / elapsed * .6 + drag.speed * .4
    drag.time = timeStamp
    drag.distance = distance
    follow(drag)
  }

  function begin(first: Drag, touch: Touch, time: number) {
    const across = touch.clientX - first.x
    const along = Math.abs(touch.clientY - first.y)
    if (Math.max(Math.abs(across), along) < FIRST_MOVE) return
    if (Math.abs(across) < along * 1.2) {
      drag = undefined
      return
    }
    dropPage()
    root.dataset.swipe = ''
    first.moving = true
    first.x = touch.clientX
    first.time = time
    follow(first, stepOf(across))
  }

  function follow(current: Drag, step = stepOf(current.distance)) {
    if (current.overChart || stillMotion.matches) return
    if (step !== current.step) {
      current.step = step
      dropPage()
      const to = neighbor(step)
      if (to) void bringPage(to).then(() => { if (drag === current) place(offsetOf(current), step) })
    }
    place(offsetOf(current), step)
  }

  function offsetOf({ overChart, distance }: Drag) {
    if (overChart || stillMotion.matches) return 0
    return neighbor(stepOf(distance)) ? distance : distance / 4
  }

  function end(event: TouchEvent) {
    if (!drag) return
    const last = drag
    const step = stepOf(last.distance)
    const to = last.moving && turnsPage(last, event.timeStamp) && neighbor(step)
    if (!to) return cancel()
    drag = undefined
    void go(to, step, offsetOf(last))
  }

  function cancel() {
    const last = drag
    drag = undefined
    if (last?.moving) goBack(offsetOf(last), stepOf(last.distance))
  }

  async function go(to: RouteLocationRaw, step: Step, offset: number) {
    const current = turn = { step, offset }
    let isBack = false
    const comeBack = () => {
      isBack = true
      current.offset = 0
      goBack(offset, step)
    }
    const waiting = setTimeout(comeBack, 150)
    const failed = await router.push(to).catch(() => true)
    clearTimeout(waiting)
    turn = undefined
    if (failed && !isBack) comeBack()
  }

  const stopWaiting = router.beforeEach(() => { finish?.() })
  const stopSliding = router.afterEach(async (_to, from, failure) => {
    if (failure || !turn) return
    const { step, offset } = turn
    if (stillMotion.matches) return rest()
    behind.value = from
    root.dataset.swipe = ''
    await nextTick()
    slide(offset, step, -step * innerWidth, land)
  })

  const markZoom = () => root.toggleAttribute('data-zoomed', zoomed())
  const listeners = { touchstart: start, touchmove: move, touchend: end, touchcancel: cancel }
  onMounted(() => {
    for (const [name, listener] of Object.entries(listeners)) window.addEventListener(name, listener as EventListener, { passive: true })
    visualViewport?.addEventListener('resize', markZoom)
  })
  onUnmounted(() => {
    stopWaiting()
    stopSliding()
    for (const [name, listener] of Object.entries(listeners)) window.removeEventListener(name, listener as EventListener)
    visualViewport?.removeEventListener('resize', markZoom)
  })
}
