<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref } from 'vue'
import { budgetMoney } from '../../utils/budget'
import { planColor } from '../../design/planColors'
import Glyph from '../../design/Glyph.vue'
import type { CopyGroup } from './copyGroups'

const props = defineProps<{ groups: CopyGroup[]; disabled: boolean }>()
const selected = defineModel<Set<string>>({ required: true })
const search = ref('')
const expanded = ref(new Set<string>())
const query = computed(() => search.value.trim().toLowerCase())
const all = computed(() => props.groups.flatMap(g => g.items))
const names = { income: tr('income'), costs: tr('expenses'), pocket: tr('pockets') }
const sections = computed(() => (['income', 'costs', 'pocket'] as const).map(key => {
  const groups = props.groups.filter(g => g.section === key).map(g => {
    const matches = !query.value || g.name.toLowerCase().includes(query.value)
    const items = matches ? g.items : g.items.filter(item => item.name.toLowerCase().includes(query.value))
    const count = items.filter(item => selected.value.has(item.id)).length
    const amount = items.reduce((sum, item) => sum + (selected.value.has(item.id) ? item.amount * (item.weekly ?? 1) : 0), 0)
    return { ...g, items, count, amount, showIcons: g.items.some(item => item.icon), open: Boolean(query.value) || expanded.value.has(g.id) }
  }).filter(g => g.items.length)
  const items = groups.flatMap(g => g.items)
  return { key, name: names[key], groups, items, count: items.filter(item => selected.value.has(item.id)).length }
}).filter(s => s.groups.length))
const visible = computed(() => sections.value.flatMap(s => s.items))
const checked = computed(() => visible.value.filter(item => selected.value.has(item.id)).length)
function toggle(items: CopyGroup['items']) {
  const next = new Set(selected.value)
  const remove = items.every(item => next.has(item.id))
  for (const { id } of items) {
    if (remove) next.delete(id)
    else next.add(id)
  }
  selected.value = next
}
function expand(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}
</script>

<template>
  <div class="copy-list">
    <div class="copy-tools">
      <label>
        <input type="checkbox" :aria-label="query ? $t('allMatchingItems') : $t('allItems')" :disabled="disabled || !visible.length"
          :checked="!!visible.length && checked === visible.length" :indeterminate="checked > 0 && checked < visible.length" @change="toggle(visible)">
        <span>{{ query ? $t('matches') : $t('allItems') }}</span>
        <small>{{ selected.size }}/{{ all.length }}</small>
      </label>
      <label class="find">
        <i class="pi pi-search" aria-hidden="true" />
        <input v-model="search" type="search" :placeholder="$t('findAnItem')" :aria-label="$t('findACategoryOrItem')">
      </label>
    </div>
    <div class="copy-scroll" role="group" :aria-label="$t('chooseWhatToCopy')">
      <p v-if="!visible.length" role="status">{{ $t('noCategoriesOrItemsMatchYourSearch') }}</p>
      <section v-for="section in sections" :key="section.key">
        <label v-if="section.key !== 'pocket'" class="copy-section">
          <input type="checkbox" :aria-label="$t('all') + ' ' + section.name.toLowerCase()" :disabled="disabled"
            :checked="section.count === section.items.length" :indeterminate="section.count > 0 && section.count < section.items.length" @change="toggle(section.items)">
          {{ section.name }}
          <small>{{ section.count }}/{{ section.items.length }}</small>
        </label>
        <div v-for="group in section.groups" :key="group.id" class="copy-group">
          <div class="copy-heading">
            <label>
              <input type="checkbox" :disabled="disabled" :aria-label="group.name"
                :checked="group.count === group.items.length" :indeterminate="group.count > 0 && group.count < group.items.length" @change="toggle(group.items)">
            </label>
            <button type="button" :aria-expanded="group.open" :aria-label="group.name + ' items'" :disabled="!!query" @click="expand(group.id)">
              <Glyph :icon="group.icon" :name="group.name" :type="group.section" :color="planColor(group.name, group.section)" />
              <span>{{ group.name }}</span>
              <small>{{ group.count }}/{{ group.items.length }}</small>
              <span class="amount">{{ budgetMoney(group.amount) }}</span>
              <i :class="['pi', group.open ? 'pi-chevron-down' : 'pi-chevron-right']" aria-hidden="true" />
            </button>
          </div>
          <div v-if="group.open" class="copy-children">
            <label v-for="item in group.items" :key="item.id">
              <input type="checkbox" :aria-label="item.name" :disabled="disabled" :checked="selected.has(item.id)" @change="toggle([item])">
              <Glyph v-if="group.showIcons" class="copy-icon" :icon="item.icon" :name="item.name" :type="group.section" :color="planColor(item.name, group.section)" />
              <span>{{ item.name }}<small v-if="item.once">{{ $t('oneOff') }}</small><small v-if="item.weekly">{{ item.weekly }} × {{ budgetMoney(item.amount) }}</small></span>
              <span class="amount">{{ budgetMoney(item.amount * (item.weekly ?? 1)) }}</span>
            </label>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.copy-children .copy-icon { flex: none; width: 1.55rem; height: 1.55rem; }
.copy-icon :deep(svg) { width: 1rem; height: 1rem; }
.copy-list { border: 1px solid var(--wt-surface-border); border-radius: var(--wt-radius); overflow: hidden; min-width: 0; font-size: .86rem; }
.copy-tools, label, .copy-heading, button { display: flex; align-items: center; gap: .55rem; }
.copy-tools { padding: .5rem .75rem; justify-content: space-between; border-bottom: 1px solid var(--wt-surface-border); }
.copy-tools > label:first-child { white-space: nowrap; font-weight: 600; }
.find { gap: .42rem; padding: 0 .55rem; border-radius: .5rem; border: 1px solid var(--wt-surface-border); color: var(--wt-text-muted); max-width: 12rem; min-width: 0; }
.find:focus-within { border-color: var(--wt-action); }
.find input { width: 100%; padding: .42rem 0; min-width: 0; background: transparent; font-size: .82rem; color: var(--wt-text); outline: none; }
.find i { font-size: .8rem; }
.copy-scroll { height: clamp(16rem, 50dvh, 29rem); overflow: auto; overscroll-behavior: contain; }
.copy-scroll > p { padding: 1rem; color: var(--wt-text-muted); }
label, input[type=checkbox], button:enabled { cursor: pointer; }
input[type=checkbox] { width: 1.05rem; height: 1.05rem; flex: none; margin: 0; accent-color: var(--wt-action); }
.copy-section { font-weight: 600; background: var(--wt-bg); min-height: 2rem; padding: .4rem .75rem; font-size: .83rem; }
.copy-group { border-top: 1px solid var(--wt-surface-border); }
.copy-heading { padding-inline: .75rem; gap: 0; }
.copy-heading label { align-self: stretch; padding-right: .55rem; }
button { min-width: 0; flex: 1; text-align: left; padding: .5rem 0; font-weight: 600; color: inherit; }
button:disabled { opacity: 1; }
button .pi { color: var(--wt-text-muted); font-size: .72rem; }
.copy-heading :deep(.house-glyph) { width: 1.85rem; height: 1.85rem; border-radius: .55rem; }
.copy-heading :deep(svg) { width: 1rem; height: 1rem; }
span { min-width: 0; overflow-wrap: anywhere; }
small { color: var(--wt-text-muted); font-variant-numeric: tabular-nums; font-size: .75rem; font-weight: 500; }
.amount { margin-left: auto; font-size: .81rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.copy-children label { padding: .5rem 2rem .5rem 2.4rem; font-size: .83rem; min-height: 2.3rem; }
.copy-children small { display: block; }
.copy-children label:has(input:not(:checked)) .amount { color: var(--wt-text-muted); }
.copy-heading:hover, .copy-children label:hover, .copy-section:hover { background: var(--wt-hover); }
@media (max-width: 760px) {
  .copy-scroll { height: clamp(14rem, 37dvh, 23rem); }
}
@media (max-width: 440px) {
  .copy-section, .copy-heading, .copy-tools { padding-inline: .5rem; }
  .copy-heading :deep(.house-glyph) { display: none; }
  .copy-children label { padding-inline: 1.25rem 1.4rem; }
  button, .copy-tools, label { gap: .38rem; }
  .amount { font-size: .78rem; }
}
</style>
