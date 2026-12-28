import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'
import { useRoute } from 'vue-router'

const fullCard: InjectionKey<ComputedRef<string | undefined>> = Symbol('full card')

export function provideFullCard<Card extends string>(cards: () => Card[]) {
  const route = useRoute()
  const card = computed(() => cards().find(card => card === route.query.card))
  provide(fullCard, card)
  return card
}

export const useFullCard = () => inject(fullCard)!
