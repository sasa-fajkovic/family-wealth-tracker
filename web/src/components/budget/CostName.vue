<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import Glyph from '../../design/Glyph.vue'
import { joined } from '../../design/plan'
import type { HouseholdMonth } from '../../types'
import type { CostLine } from '../../types/budget'
import { hasKeyboard } from '../../utils/keyboard'
import { startsWords } from '../../utils/search'

const props = defineProps<{ earlier: CostLine[]; household: Pick<HouseholdMonth, 'categories' | 'persons'> }>()
const name = defineModel<string>({ required: true })
const emit = defineEmits<{ pick: [cost: CostLine] }>()
const id = useId()
const typing = ref(false)
const active = ref(-1)
const list = ref<HTMLElement>()
const found = computed(() => name.value.trim() ? props.earlier.filter(cost => startsWords(name.value, cost.name)).map(cost => {
  const category = props.household.categories.find(({ id }) => id === cost.category_id)
  return { cost, category, detail: joined(category?.name, props.household.persons.find(({ id }) => id === cost.person_id)?.name) }
}) : [])
const open = computed(() => typing.value && found.value.length > 0)

function type() {
  typing.value = true
  active.value = -1
}
function pick(cost: CostLine) {
  typing.value = false
  emit('pick', cost)
}
async function move(step: 1 | -1) {
  if (!open.value) return type()
  const { length } = found.value
  active.value = active.value < 0 && step < 0 ? length - 1 : (active.value + step + length) % length
  await nextTick()
  list.value?.children[active.value]?.scrollIntoView({ block: 'nearest' })
}
function enter(event: KeyboardEvent) {
  const chosen = open.value && !event.isComposing && found.value[active.value]
  if (!chosen) return
  event.preventDefault()
  pick(chosen.cost)
}
function escape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  typing.value = false
}
</script>

<template>
  <div class="cost-name">
    <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" :autofocus="hasKeyboard()" :placeholder="$t('costExample')"
      v-bind="earlier.length ? { 'role': 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': open, 'aria-controls': id, 'aria-activedescendant': open && active >= 0 ? id + '-' + active : undefined } : {}"
      @input="type" @blur="typing = false" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter="enter" @keydown.esc="escape"></label>
    <ul v-if="open" :id="id" ref="list" role="listbox" :aria-label="$t('costs')" @mousedown.prevent>
      <li v-for="({ cost, category, detail }, index) in found" :id="id + '-' + index" :key="cost.id" role="option" :aria-selected="index === active" @click="pick(cost)">
        <Glyph :name="cost.name" :icon="cost.icon ?? category?.icon" type="costs" :color="category?.color" />
        <span>{{ cost.name }}<small>{{ detail }}</small></span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.cost-name { min-width: 0; }
ul {
  position: absolute; z-index: 2; inset: calc(100% + .3rem) 0 auto; display: grid; gap: 2px; max-height: 17rem; padding: .3rem; overflow-y: auto; overscroll-behavior: contain;
  border: 1px solid var(--wt-field-border); border-radius: var(--wt-radius); background: var(--wt-surface); box-shadow: 0 .6rem 1.8rem #0a16201f;
}
li { display: flex; align-items: center; gap: .7rem; min-height: 2.75rem; padding: .35rem .55rem; border-radius: var(--wt-radius); cursor: pointer; line-height: 1.3; }
li:is(:hover, [aria-selected=true]) { background: var(--wt-hover); }
li[aria-selected=true] { outline: 1px solid var(--wt-accent); outline-offset: -1px; }
li span { min-width: 0; overflow-wrap: anywhere; }
small { display: block; color: var(--wt-text-muted); font-size: .8rem; }
.house-glyph { width: 1.9rem; height: 1.9rem; }
.house-glyph :deep(svg) { width: 1.05rem; height: 1.05rem; }
</style>
