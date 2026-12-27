import { computed, nextTick, shallowRef } from 'vue'

export type UnsavedChoice = 'save' | 'discard' | 'stay'

interface Edits {
  left: () => boolean
  save: () => unknown
  discard: () => unknown
}

export function useUnsavedChoice() {
  const pending = shallowRef<(choice: UnsavedChoice) => void>()
  const asking = computed(() => !!pending.value)
  function choose(choice: UnsavedChoice) {
    pending.value?.(choice)
    pending.value = undefined
  }
  function ask() {
    if (pending.value) return Promise.resolve<UnsavedChoice>('stay')
    return new Promise<UnsavedChoice>(resolve => { pending.value = resolve })
  }
  async function leaveField(field: HTMLElement, { left, save, discard }: Edits) {
    field.blur()
    await nextTick()
    if (asking.value || !left()) return
    const choice = await ask()
    if (choice === 'save') await save()
    else if (choice === 'discard') discard()
    else field.focus({ preventScroll: true })
  }
  return { asking, ask, choose, leaveField }
}
