import { ref, watch, type Ref } from 'vue'

export function useSize(plot: Ref<HTMLElement | undefined>) {
  const size = ref({ width: 0, height: 0 })
  watch(plot, (node, _, cleanup) => {
    if (!node) return
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => { size.value = { width, height } })
    observer.observe(node)
    cleanup(() => observer.disconnect())
  })
  return size
}
