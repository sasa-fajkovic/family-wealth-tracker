import { ref } from 'vue'

const query = window.matchMedia('(max-width: 639px)')
const phone = ref(query.matches)
query.addEventListener('change', event => { phone.value = event.matches })

export function usePhoneLayout() {
  return phone
}
