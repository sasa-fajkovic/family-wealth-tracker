import { ref, watch, type Ref } from 'vue'
import { weekCapacities } from '../utils/calendarLayout'

function outsideHeight(element: HTMLElement) {
  const style = getComputedStyle(element)
  return element.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom)
}

export function useCalendarCapacity(grid: Ref<HTMLElement | undefined>, demand: Ref<number[]>, limit: number) {
  const capacity = ref<number[]>([])
  watch([grid, demand], ([days, counts], _, cleanup) => {
    if (!days) return
    const heading = days.querySelector<HTMLElement>('.day-header')
    const cell = days.querySelector<HTMLElement>('.calendar-day')
    const entry = days.querySelector<HTMLElement>('.calendar-payment')
    const footer = days.parentElement?.nextElementSibling
    const page = days.closest('.wt-page-inner')
    if (!cell || !entry || !heading) return
    const measure = () => {
      if (getComputedStyle(days).display !== 'grid') return
      if (days.querySelector('[aria-expanded=true]') || footer?.querySelector('[aria-expanded=true]')) return
      const style = getComputedStyle(cell)
      const gap = parseFloat(getComputedStyle(days).rowGap)
      const reserved = footer instanceof HTMLElement && footer.matches('.unscheduled') ? outsideHeight(footer) : 0
      const bottom = page ? parseFloat(getComputedStyle(page).paddingBottom) : 0
      const scrolled = days.closest('.page-beside') ? 0 : -days.closest('.house-shell')!.getBoundingClientRect().top
      const available = window.innerHeight - (days.getBoundingClientRect().top + scrolled)
        - gap * (counts.length - 1) - reserved - bottom - 2
      const next = weekCapacities(counts, {
        available,
        headerHeight: outsideHeight(heading) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
        minHeight: parseFloat(style.minHeight),
        itemHeight: outsideHeight(entry),
        limit,
      })
      if (capacity.value.some((v, i) => v !== next[i]) || capacity.value.length !== next.length) capacity.value = next
    }
    const observer = new ResizeObserver(measure)
    if (page) observer.observe(page)
    observer.observe(days)
    window.addEventListener('resize', measure)
    measure()
    cleanup(() => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    })
  }, { flush: 'post' })
  return capacity
}
