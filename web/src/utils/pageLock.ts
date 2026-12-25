import { hasKeyboard } from './keyboard'

export function lockPageBehindPopups(page: HTMLElement) {
  if (hasKeyboard()) return
  new MutationObserver(() => {
    const open = !!document.querySelector('body > .p-dialog-mask')
    if (open === page.classList.contains('page-locked')) return
    const top = open ? window.scrollY : page.scrollTop
    page.classList.toggle('page-locked', open)
    if (open) page.scrollTop = top
    else window.scrollTo({ top })
  }).observe(document.body, { childList: true })
}
