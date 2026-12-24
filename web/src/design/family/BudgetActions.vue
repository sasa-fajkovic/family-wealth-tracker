<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { Ellipsis } from '@lucide/vue'
import Menu from 'primevue/menu'

export interface LineAction {
  label: string
  icon: string
  danger?: boolean
  disabled?: boolean
  run: (opener: HTMLElement) => void
}
const props = defineProps<{ name: string; actions: LineAction[] }>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<InstanceType<typeof Menu>>()
const id = useId()
const open = ref(false)
const used = ref(false)

const items = computed(() => props.actions.map(({ label, icon, danger, disabled, run }) => ({
  label, disabled, icon: 'pi pi-' + icon, class: danger ? 'destructive' : undefined,
  command() {
    trigger.value!.focus({ preventScroll: true })
    run(trigger.value!)
  },
})))

async function toggle(event: Event) {
  used.value = true
  await nextTick()
  menu.value?.toggle(event, trigger.value)
}
</script>

<template>
  <button ref="trigger" class="line-menu" type="button" aria-haspopup="menu" :aria-controls="id" :aria-expanded="open"
    :aria-label="$t('moreOptionsFor') + ' ' + name" :title="$t('moreOptions')" @click="toggle">
    <Ellipsis :size="19" aria-hidden="true" />
  </button>
  <Menu v-if="used" ref="menu" :id="id" class="willow-actions" popup :model="items" @show="open = true" @hide="open = false" />
</template>

<style>
.line-menu {
  display: grid;
  place-items: center;
  flex: none;
  width: 2.1rem;
  height: 2.1rem;
  border-radius: 50%;
  color: var(--wt-text-muted);
}
.line-menu:is(:hover, [aria-expanded=true]) { color: var(--wt-accent); background: var(--wt-selected); }
@media (pointer: coarse) {
  .line-menu { width: 2.75rem; height: 2.75rem; }
}
html[data-family=willow] .willow-actions {
  --p-menu-background: var(--wt-surface);
  --p-menu-border-color: var(--wt-surface-border);
  --p-menu-border-radius: .9rem;
  --p-menu-separator-border-color: var(--wt-surface-border);
  --p-menu-item-color: var(--wt-text);
  --p-menu-item-icon-color: var(--wt-text-muted);
  --p-menu-item-focus-background: var(--wt-selected);
  --p-menu-item-focus-color: var(--wt-text);
  --p-menu-item-icon-focus-color: var(--wt-text);
  --p-menu-list-padding: .35rem;
  --p-menu-item-padding: .65rem .8rem;
  --p-menu-item-gap: .65rem;
  --p-menu-item-border-radius: .6rem;
  font-size: .9rem;
}
html[data-family=willow] .willow-actions .destructive {
  --p-menu-item-color: var(--wt-danger);
  --p-menu-item-icon-color: var(--wt-danger);
  --p-menu-item-focus-color: var(--wt-danger);
  --p-menu-item-icon-focus-color: var(--wt-danger);
  --p-menu-item-focus-background: color-mix(in srgb, var(--wt-danger) 9%, var(--wt-surface));
}
</style>
