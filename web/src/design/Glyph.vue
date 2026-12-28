<script setup lang="ts">
import { computed } from 'vue'
import { Baby, Banknote, BookOpen, BriefcaseBusiness, Bus, Car, ChartNoAxesCombined, Clapperboard, Coffee, CreditCard, Croissant, Droplets, Fuel, Gift, Hammer, Heart, HeartPulse, House, Landmark, LifeBuoy, Luggage, PawPrint, PiggyBank, ReceiptText, Scissors, Shirt, ShoppingBasket, Smartphone, Tag, Tags, Umbrella, Users, Utensils, Wifi, Zap } from '@lucide/vue'
import type { IconId } from '../types'
import { readableInk } from '../utils/color'
import { iconCatalog } from './icons'

const props = defineProps<{ name: string; icon?: IconId | null; type?: 'income' | 'costs' | 'pocket' | 'asset' | 'liability' | 'category' | 'person'; index?: number; color?: string; itemColor?: string | null }>()
const types = { income: Banknote, costs: ReceiptText, pocket: PiggyBank, asset: Landmark, liability: CreditCard, category: Tags, person: Users }
const icons: [RegExp, typeof Tag][] = [
  [/stream|netflix|subscr|abo\b|entertain|media|cinema|movie|music|spotif|disney|youtube|hulu/i, Clapperboard],
  [/kita|kinderg|child|school meal|nursery|daycare|baby|kids/i, Baby],
  [/salary|wage|paycheck|gehalt|lohn\b/i, BriefcaseBusiness],
  [/bakery|bread|baker|bäck/i, Croissant],
  [/pets?\b|\bdog|\bcat\b|tierarzt/i, PawPrint],
  [/water|wasser/i, Droplets],
  [/electr|gas\b|power|utilit|energy|strom|heiz/i, Zap],
  [/\bsport|gym|health|arzt|pharm|medical|fitness|dentist/i, HeartPulse],
  [/food|eating|restaurant|meal|dining|takeout|essen/i, Utensils],
  [/grocer|supermarket|shopping|lebensmittel/i, ShoppingBasket],
  [/insur|versicher|protection/i, Umbrella],
  [/phone|mobile|handy/i, Smartphone],
  [/internet|wifi|network|telecom/i, Wifi],
  [/mortgage|\brent|\bhome\b|property|house|miete|wohn|apartment/i, House],
  [/transit|commut|train|bus\b|bahn|transport/i, Bus],
  [/fuel|petrol|gasoline|benzin/i, Fuel],
  [/car\b|auto|mobility|vehicle/i, Car],
  [/repair|renovation|maintenan/i, Hammer],
  [/haircut|friseur/i, Scissors],
  [/clothing|clothes|kleidung/i, Shirt],
  [/holiday|urlaub|travel|trip|vacation/i, Luggage],
  [/educat|tuition|school|book|study/i, BookOpen],
  [/coffee|café|cafe/i, Coffee],
  [/emergency|notfall|rainy day/i, LifeBuoy],
  [/bills?\b|rechnungen/i, ReceiptText],
  [/invest|etf|stocks?|shares?/i, ChartNoAxesCombined],
  [/bank|konto|savings|pension/i, Landmark],
  [/birthday|gift|present/i, Gift],
  [/family|donat|support/i, Heart],
]
const symbol = computed(() => props.icon ? iconCatalog[props.icon].symbol : icons.find(([pattern]) => pattern.test(props.name))?.[1] ?? (props.type ? types[props.type] : Tag))
const colors = ['main','fund','out','blue','in','gold','pink']
const tint = computed(() => 'var(--chart-' + colors[(props.index ?? 0) % colors.length] + ')')
const ink = computed(() => props.itemColor ? readableInk(props.itemColor) : undefined)
</script>

<template>
  <span class="house-glyph" :class="{ 'item-color': itemColor }" :style="{ '--tint': itemColor || color || tint, '--ink': ink }" aria-hidden="true"><component :is="symbol" /></span>
</template>

<style>
.house-glyph { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 2.45rem; height: 2.45rem; border-radius: calc(var(--wt-radius) + 1px); background: color-mix(in srgb, var(--tint) 14%, var(--wt-surface)); color: color-mix(in srgb, var(--tint) 56%, var(--wt-text)); }
.house-glyph.item-color { background: var(--tint); color: var(--ink); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 50%, var(--wt-text)); }
</style>
