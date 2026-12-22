import { inject, onScopeDispose, provide, shallowRef, watch, type InjectionKey } from 'vue'
import { useRoute } from 'vue-router'

export interface DangerPrompt {
  title: string
  review?: string
  message: string
  action: string
  others?: string[]
  settled?: () => boolean
}

export type Answer = boolean | number
type Question = DangerPrompt & { resolve: (answer: Answer) => void }
const dangerKey: InjectionKey<ReturnType<typeof createConfirmation>> = Symbol('danger')

function createConfirmation() {
  const question = shallowRef<Question>()
  const route = useRoute()
  function answer(accepted: Answer) {
    const current = question.value
    question.value = undefined
    current?.resolve(accepted)
  }
  watch(() => route.fullPath, () => answer(false))
  watch(() => question.value?.settled?.(), settled => { if (settled) answer(true) })
  return { question, answer }
}

export function provideDangerConfirm() {
  const service = createConfirmation()
  provide(dangerKey, service)
  return service
}

export function useDangerConfirm() {
  const { question, answer } = inject(dangerKey)!
  let pending: Question | undefined
  let disposed = false
  onScopeDispose(() => {
    disposed = true
    if (pending && pending === question.value) answer(false)
  })
  return (prompt: DangerPrompt) => new Promise<Answer>(resolve => {
    if (disposed || question.value) return resolve(false)
    pending = { ...prompt, resolve }
    question.value = pending
  })
}
