<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref } from 'vue'
import { Pencil } from '@lucide/vue'
import type { IconId } from '../../types'
import Glyph from '../../design/Glyph.vue'
import { iconCatalog } from '../../design/icons'
import { planColor } from '../../design/planColors'
import IconPicker from './IconPicker.vue'

const props = defineProps<{
  kind: 'item' | 'category'
  name: string
  section: 'income' | 'costs' | 'pocket' | 'asset' | 'liability' | 'category'
  color?: string
  category?: string
  fallback?: IconId | null
  colored?: boolean
  disabled?: boolean
}>()
const model = defineModel<IconId>()
const itemColor = defineModel<string>('itemColor')
const open = ref(false)
const locked = inject('choicesLocked', ref(false))
const made = inject('choiceMade', () => {})
const tint = computed(() => props.color ?? planColor(props.name, props.section))
const automaticName = computed(() => [props.name, props.category].filter(Boolean).join(' '))
const label = computed(() => tr(props.kind === 'item' ? 'changeItemIcon' : 'changeCategoryIcon', { icon: model.value ? iconCatalog[model.value].label : tr('automatic') }))
function choose(icon?: IconId) {
  model.value = icon
  open.value = false
  made()
}
function paint(color?: string) {
  itemColor.value = color
  made()
}
</script>

<template>
  <div class="icon-field">
    <span>{{ $t(colored ? 'iconAndColor' : 'icon') }}</span>
    <button type="button" aria-haspopup="dialog" :disabled="locked || disabled" :aria-label="label" :title="label" @click="open = true">
      <Glyph :name="automaticName" :icon="model ?? fallback" :color="tint" :item-color="itemColor" :type="section" />
      <Pencil aria-hidden="true" class="pencil" :size="15" />
    </button>
    <IconPicker v-if="open" :kind="kind" :name="name" :section="section" :icon="model" :color="tint"
      :automatic-name="automaticName" :fallback="fallback" :colored="colored" :item-color="itemColor"
      @choose="choose" @color="paint" @close="open = false" />
  </div>
</template>

<style scoped>
.icon-field { display: grid; justify-items: center; gap: .35rem; font-size: .83rem; font-weight: 600; color: var(--wt-control-text); }
.icon-field button { position: relative; display: grid; place-items: center; width: 2.65rem; height: 2.65rem; border-radius: 50%; }
.icon-field button:is(:hover, :focus-visible) { outline: 2px solid var(--wt-accent); outline-offset: 1px; }
.pencil { position: absolute; bottom: -.05rem; right: -.05rem; border-radius: 50%; padding: 2px; color: var(--wt-surface); background: var(--wt-text); }
</style>
