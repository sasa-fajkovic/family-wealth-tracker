const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))

export function highlight(element: HTMLElement) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  element.animate(
    [{ backgroundColor: 'var(--wt-selected)', boxShadow: '0 0 0 .4rem var(--wt-selected)', borderRadius: '.5rem' }, {}],
    { duration: 2400, easing: still ? 'steps(1, end)' : 'ease-in' },
  )
}

type Place = { focus?: HTMLElement | null; block?: ScrollLogicalPosition }

export async function goToElement(element: HTMLElement, { focus, block = 'start' }: Place = {}) {
  await nextFrame()
  element.style.scrollMarginTop = 'calc(var(--nav-height) + .75rem)'
  element.scrollIntoView({ block })
  const target = focus ?? element
  if (target.tabIndex < 0) target.tabIndex = -1
  target.focus({ preventScroll: true })
}

export async function revealElement(element: HTMLElement, place?: Place) {
  await goToElement(element, place)
  highlight(element)
}
