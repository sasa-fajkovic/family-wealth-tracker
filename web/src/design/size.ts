import { ref, watch, type Ref } from 'vue'

const phone = matchMedia('(max-width: 767px)')
export const onPhone = ref(phone.matches)
phone.addEventListener('change', () => { onPhone.value = phone.matches })

const text = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16

export function useSize(plot: Readonly<Ref<HTMLElement | null | undefined>>) {
  const size = ref({ width: 0, height: 0, text: 1 })
  watch(plot, (node, _, cleanup) => {
    if (!node) return
    const { width, height } = node.getBoundingClientRect()
    size.value = { width, height, text: text() }
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => { size.value = { width, height, text: text() } })
    observer.observe(node)
    cleanup(() => observer.disconnect())
  })
  return size
}
