import { computed, shallowRef } from 'vue'

export type UnsavedChoice = 'save' | 'discard' | 'stay'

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
  return { asking, ask, choose }
}
