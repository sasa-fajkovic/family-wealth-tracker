<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, useId, watch } from 'vue'
import { Ellipsis } from '@lucide/vue'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import type { BudgetOccurrence } from '../../types/budget'

const props = defineProps<{ category?: string; row?: BudgetOccurrence; disabled: boolean }>()
const emit = defineEmits<{ icon: [row?: BudgetOccurrence]; edit: [row: BudgetOccurrence, opener: HTMLElement]; remove: [row: BudgetOccurrence]; category: [kind: 'rename' | 'remove'] }>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<InstanceType<typeof Menu>>()
const id = useId()
const open = ref(false)

function action(label: string, icon: string, run: (opener: HTMLElement) => void): MenuItem {
  return {
    label, icon: 'pi pi-' + icon, class: icon === 'trash' ? 'destructive' : undefined,
    command() {
      if (!trigger.value || props.disabled) return
      trigger.value.focus({ preventScroll: true })
      run(trigger.value)
    },
  }
}
const options = computed(() => {
  const { row, category } = props
  const items: MenuItem[] = []
  if (row) {
    items.push(action(tr('editItem'), 'pencil', opener => emit('edit', row, opener)))
    items.push(action(tr('changeItemIcon'), 'image', () => emit('icon', row)))
    items.push(action(tr('removeItemLabel'), 'trash', () => emit('remove', row)))
  }
  if (category) {
    if (row) items.push({ separator: true })
    items.push(action(tr('renameCategory'), 'pen-to-square', () => emit('category', 'rename')))
    items.push(action(tr('changeCategoryIcon'), 'image', () => emit('icon')))
    items.push(action(tr('removeCategoryLabel'), 'trash', () => emit('category', 'remove')))
  }
  return items
})
watch(() => props.disabled, disabled => { if (disabled) menu.value?.hide() })
</script>

<template>
  <button ref="trigger" class="more" type="button" :data-budget-opener="row && 'more-' + row.id" :disabled="disabled" aria-haspopup="menu" :aria-controls="id" :aria-expanded="open"
    :aria-label="$t('moreOptionsFor') + ' ' + (category ?? row?.label)" :title="$t('moreOptions')" @click="menu?.toggle($event)">
    <Ellipsis :size="19" aria-hidden="true" />
  </button>
  <Menu ref="menu" :id="id" class="willow-actions" popup :model="options" @show="open = true" @hide="open = false" />
</template>

<style>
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
