import { ref } from 'vue'
export const reviewVersion = ref(0)
export function reviewChanged() {
  reviewVersion.value++
}
