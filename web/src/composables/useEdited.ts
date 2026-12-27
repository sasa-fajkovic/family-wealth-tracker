import { computed } from 'vue'

export function useEdited(state: () => unknown) {
  const start = JSON.stringify(state())
  return computed(() => JSON.stringify(state()) !== start)
}
