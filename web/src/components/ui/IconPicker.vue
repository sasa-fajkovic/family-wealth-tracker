<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, watch } from 'vue'
import { Check, Search, X } from '@lucide/vue'
import Button from 'primevue/button'
import ColorPicker from 'primevue/colorpicker'
import Dialog from 'primevue/dialog'
import Glyph from '../../design/Glyph.vue'
import { iconCatalog, iconGroups } from '../../design/icons'
import type { IconId } from '../../types'
import { itemSwatches } from '../../utils/palette'

const props = defineProps<{
  kind: 'item' | 'category'
  name: string
  section: 'income' | 'costs' | 'asset' | 'liability'
  household?: boolean
  fallback?: IconId | null
  automaticName?: string
  icon?: IconId
  color: string
  itemColor?: string
  once?: boolean
  saving?: boolean
  problem?: string
  conflict?: boolean
}>()
const emit = defineEmits<{ choose: [icon?: IconId]; color: [value?: string]; close: [] }>()
const scope = computed(() => {
  if (props.household) return props.kind === 'category' ? tr('householdCategory')
    : { income: tr('incomeSourceLabel'), asset: tr('asset'), liability: tr('debt'), costs: tr('expense') }[props.section]
  return props.once ? tr('oneOffItem') : props.kind === 'category' ? tr('categoryInAllMonths') : tr('itemInAllMonths')
})
const colored = computed(() => props.household && props.kind === 'item')
const picked = computed(() => props.itemColor?.toLowerCase())
const customColor = computed(() => !!picked.value && !itemSwatches.some(swatch => swatch.value === picked.value))
const customLabel = computed(() => tr('customColor') + (customColor.value ? ' ' + picked.value : ''))
const mixing = ref(false)
const dismissing = ref(false)
const hex = computed({
  get: () => (picked.value ?? itemSwatches[0].value).slice(1),
  set: value => emit('color', '#' + value),
})
const search = ref('')
const input = ref<HTMLInputElement>()
const results = ref<HTMLElement>()
const locked = computed(() => props.saving || props.conflict)
const query = computed(() => search.value.trim().toLowerCase())
const groups = computed(() => {
  if (!query.value) return iconGroups
  const words = query.value.split(/\s+/)
  return iconGroups.map(({ group, options }) => ({
    group,
    options: options.filter(option => {
      const terms = [option.label, option.keywords, option.id, group].join(' ').toLowerCase()
      return words.every(word => terms.includes(word))
    }),
  })).filter(group => group.options.length)
})
const count = computed(() => groups.value.reduce((sum, group) => sum + group.options.length, 0))
const autofocus = window.matchMedia('(pointer: fine)').matches
watch(query, () => results.value?.scrollTo(0, 0))

function choose(icon?: IconId) {
  if (locked.value) return
  if (icon === props.icon) emit('close')
  else emit('choose', icon)
}

function clear() {
  search.value = ''
  input.value?.focus()
}

function move(event: KeyboardEvent) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp']
  if (!keys.includes(event.key) || !results.value) return
  const buttons = Array.from(results.value.querySelectorAll('button'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0 && event.key !== 'ArrowDown') return
  event.preventDefault()
  const columns = getComputedStyle(results.value.querySelector('.options') ?? results.value).gridTemplateColumns.split(' ').length
  const step = [-1, 1, columns, -columns][keys.indexOf(event.key)]
  const target = index < 0 ? 0 : index + step
  if (target < 0) input.value?.focus()
  else buttons[Math.min(target, buttons.length - 1)]?.focus()
}
</script>

<template>
  <Dialog visible modal :header="$t('chooseAnIcon')" :dismissable-mask="!saving" :draggable="false" :closable="!saving" :close-on-escape="false"
    @keydown.esc.stop="!$event.isComposing && !saving && emit('close')"
    :style="{ width: '37rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="emit('close')">
    <div class="icon-picker">
      <div class="target">
        <Glyph :icon="icon ?? fallback" :name="automaticName ?? name" :color="color" :item-color="itemColor" :type="section" />
        <div>
          <strong>{{ name.trim() || (kind === 'category' ? $t('newCategory') : $t('newItem')) }}</strong>
          <p>{{ icon ? iconCatalog[icon].label : $t('automatic') }} · {{ scope }}</p>
        </div>
        <Button v-if="colored" class="done" size="small" :label="$t('done')" @click="emit('close')" />
      </div>
      <div v-if="colored" class="colors" role="group" :aria-label="$t('iconColor')">
        <button type="button" class="inherit" :aria-pressed="!itemColor" @click="emit('color')">
          <i :style="{ background: color }" />{{ $t('categoryColor') }}
        </button>
        <div class="house-swatches">
          <button v-for="swatch in itemSwatches" :key="swatch.value" type="button" :aria-label="swatch.label" :title="swatch.label"
            :aria-pressed="picked === swatch.value" :style="{ background: swatch.value }" @click="emit('color', swatch.value)" />
          <ColorPicker v-model="hex" format="hex" class="mixer" :class="{ chosen: customColor }"
            :pt="{ preview: { 'aria-label': customLabel, title: customLabel } }"
            @show="mixing = true" @hide="mixing = false" @keydown.capture="dismissing = mixing" @keydown.esc="dismissing && $event.stopPropagation()" />
        </div>
      </div>
      <div class="tools">
        <div class="search">
          <Search :size="17" aria-hidden="true" />
          <input ref="input" v-model="search" :aria-label="$t('searchIcons')" :placeholder="$t('searchIcons')" :autofocus="autofocus"
            autocomplete="off" :disabled="locked" @keydown.down="move" @keydown.enter.prevent="count === 1 && choose(groups[0].options[0].id)">
          <button v-if="search" type="button" :aria-label="$t('clearSearch')" :disabled="locked" @click="clear"><X :size="16" /></button>
        </div>
        <button type="button" class="automatic" :aria-pressed="!icon" :disabled="locked" :title="fallback ? (household ? $t('useTheTypeIcon') : $t('useTheCategoryIcon')) : $t('chooseAutomaticallyFromTheName')" @click="choose()">
          <Glyph :name="automaticName ?? name" :icon="fallback" :type="section" :color="color" :item-color="itemColor" /> {{ $t('automatic') }}
        </button>
      </div>
      <p v-if="problem" role="alert" class="error">{{ problem }}
        <button v-if="conflict" type="button" @click="emit('close')">{{ $t('reloadBudget') }}</button>
      </p>
      <span class="sr-only" aria-live="polite">{{ $t('iconsCount', count) }}</span>
      <div ref="results" class="results" @keydown="move">
        <section v-for="group in groups" :key="group.group">
          <h3>{{ group.group }}</h3>
          <div class="options">
            <button v-for="option in group.options" :key="option.id" type="button" :aria-pressed="icon === option.id"
              :disabled="locked" @click="choose(option.id)">
              <component :is="option.symbol" :size="22" aria-hidden="true" />
              {{ option.label }}
              <Check v-if="icon === option.id" class="check" :size="13" aria-hidden="true" />
            </button>
          </div>
        </section>
        <div v-if="!count" class="empty">{{ $t('noMatchingIcons') }} <button type="button" @click="clear">{{ $t('showAllIcons') }}</button></div>
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
.icon-picker { display: grid; gap: .85rem; font-size: .88rem; color: var(--wt-text); }
.target, .tools, .search, .automatic { display: flex; align-items: center; gap: .65rem; }
.target { overflow-wrap: anywhere; }
.target strong { display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 1rem; font-weight: 630; }
.target p { color: var(--wt-text-muted); margin: .1rem 0 0; font-size: .82rem; }
.done { flex: none; margin-left: auto; }
.colors { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem .9rem; }
.colors .house-swatches { gap: .45rem; }
.colors .house-swatches button, .mixer :deep(input) { width: 1.75rem; height: 1.75rem; min-height: 0; border-radius: 50%; }
.mixer:not(.chosen) :deep(input) { background-image: conic-gradient(#ef4444, #fbbf24, #84cc16, #0ea5e9, #6366f1, #ec4899, #ef4444); }
.mixer.chosen :deep(input) { outline: 2px solid var(--wt-text); outline-offset: 1px; }
.inherit { display: inline-flex; align-items: center; gap: .45rem; min-height: 2rem; padding-inline: .65rem .8rem; border: 1px solid var(--wt-surface-border); border-radius: .85rem; font-weight: 600; }
.inherit i { width: .8rem; height: .8rem; border-radius: 50%; }
.search { flex: 1; min-width: 0; padding-inline: .75rem .4rem; border: 1px solid var(--wt-surface-border); background: var(--paper); color: var(--wt-text-muted); }
.search:focus-within { border-color: var(--wt-accent); }
.search input { padding: 0; border: 0; box-shadow: none; outline: none; width: 100%; min-width: 0; background: transparent; color: var(--wt-text); }
.search input::placeholder { color: var(--wt-text-muted); opacity: 1; }
.search > svg { flex: none; }
.search button { display: grid; place-items: center; min-width: 1.8rem; height: 2rem; }
.automatic, .search { height: 2.7rem; border-radius: .85rem; }
.automatic { flex: none; font-weight: 600; padding-inline: .45rem .8rem; gap: .45rem; border: 1px solid var(--wt-surface-border); }
.automatic :deep(.house-glyph) { width: 1.85rem; height: 1.85rem; }
.automatic :deep(svg) { width: 1.12rem; height: 1.12rem; }
.results { overflow: auto; height: min(24.5rem, 50dvh); padding: 3px .35rem 3px 3px; margin: -3px; overscroll-behavior: contain; scrollbar-width: thin; }
.results section + section { margin-top: 1.2rem; }
.results h3 { font-weight: 620; font-size: .84rem; margin: 0 0 .45rem; color: var(--wt-text-muted); }
.options { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: .3rem; }
.options button { display: flex; flex-direction: column; justify-content: center; align-items: center; position: relative; gap: .45rem; min-height: 4.35rem;
  border: 1px solid transparent; background: var(--paper); border-radius: .85rem; font-weight: 530; font-size: .76rem; line-height: 1.2; overflow-wrap: anywhere; }
.options button > svg:first-child { color: var(--wt-accent); }
.icon-picker button:not(.done):enabled:hover { background-color: var(--wt-selected); color: var(--wt-accent); }
.icon-picker button[aria-pressed=true] { border-color: var(--wt-accent); background: var(--wt-selected); color: var(--wt-accent); }
.icon-picker button:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: 1px; }
.check { position: absolute; top: .3rem; right: .3rem; stroke-width: 3; }
.empty { padding-top: 2rem; color: var(--wt-text-muted); text-align: center; }
.error { color: var(--wt-danger); }
.empty button, .error button { color: var(--wt-accent); text-decoration: underline; text-underline-offset: .2em; }
@media (max-width: 540px) {
  .options { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .tools { gap: .4rem; }
  .search { gap: .35rem; padding-left: .5rem; }
  .automatic { padding-inline: .25rem .5rem; gap: .3rem; font-size: .82rem; }
}
@media (max-width: 360px) {
  .options { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .search > svg { display: none; }
}
</style>
