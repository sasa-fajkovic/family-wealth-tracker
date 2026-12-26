import { ref, type Ref } from 'vue'

const onLabel = ({ target }: Event) => target instanceof Element && !!target.closest('.chart-label')

export function useChartPointer(plot: Ref<HTMLElement | undefined>, spots: () => { index: number; x: number }[]) {
  const focus = ref<number>()
  let press = { x: 0, label: false, touch: false }
  const byTouch = (event: PointerEvent) => event.pointerType === 'touch'

  function near({ clientX }: MouseEvent) {
    const left = plot.value?.getBoundingClientRect().left ?? 0
    const distance = (spot: { x: number }) => Math.abs(spot.x + left - clientX)
    const [first, ...rest] = spots()
    if (first) focus.value = rest.reduce((best, spot) => distance(spot) < distance(best) ? spot : best, first).index
  }
  function down(event: PointerEvent) {
    press = { x: event.clientX, label: onLabel(event), touch: byTouch(event) }
  }
  function drag(event: PointerEvent) {
    if (!byTouch(event) || (focus.value !== undefined && !press.label) || Math.abs(event.clientX - press.x) > 8) near(event)
  }
  function leave(event: PointerEvent) {
    if (!byTouch(event)) focus.value = undefined
  }
  return { focus, near, down, drag, leave, onLabel, touched: () => press.touch }
}
