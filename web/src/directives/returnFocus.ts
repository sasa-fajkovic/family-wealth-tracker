import { nextTick, type ObjectDirective } from 'vue'

const openers = new WeakMap<HTMLElement, Element | null>()

export const vReturnFocus: ObjectDirective<HTMLElement> = {
  created(element) {
    openers.set(element, document.activeElement)
  },
  unmounted(element) {
    const opener = openers.get(element)
    void nextTick(() => {
      if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    })
  },
}
