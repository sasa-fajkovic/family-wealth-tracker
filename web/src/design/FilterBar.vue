<script setup lang="ts">
import { ref, useId } from 'vue'
import { Search, SlidersHorizontal, X } from '@lucide/vue'
defineProps<{ label: string; placeholder: string; applied: number }>()
const search = defineModel<string>({ required: true })
defineEmits<{ reset: [] }>()
const open = ref(false)
const id = useId()
</script>

<template>
  <div class="house-tools filter-bar">
    <label class="house-search">
      <Search /><input v-model="search" type="search" @keydown.esc="search = ''; ($event.target as HTMLElement).blur()" :aria-label="label" :placeholder="placeholder" />
    </label>
    <button class="filter-toggle" :class="{ active: open || applied }" type="button" :aria-controls="id" :aria-expanded="open" @click="open = !open">
      <SlidersHorizontal /> {{ $t('filters') }}<span v-if="applied"> ({{ applied }})</span>
    </button>
    <div :id="id" class="filter-extra" :class="{ expanded: open }"><slot /></div>
    <button v-if="applied" class="filter-reset" type="button" @click="$emit('reset')"><X /> {{ $t('clearFilters') }}</button>
  </div>
</template>

<style scoped>
.filter-bar { align-items: stretch; }
.filter-bar .filter-extra { display: contents; }
.filter-toggle, .filter-reset { color: var(--wt-control-text); align-items: center; justify-content: center; gap: .38rem; font-size: .86rem; font-weight: 600; border-radius: var(--wt-radius); padding: .5rem .7rem; }
.filter-toggle { display: none; background: var(--wt-surface); border: 1px solid var(--wt-field-border); }
.filter-reset { display: inline-flex; color: var(--wt-accent); }
.filter-toggle.active, .filter-toggle:hover, .filter-reset:hover { background: var(--wt-selected); color: var(--wt-accent); }
@media (max-width: 975px) {
  .house-tools.filter-bar { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .5rem; }
  .filter-bar .house-search { grid-column: auto; }
  .filter-bar input { font-size: 1rem; }
  .filter-toggle { display: inline-flex; }
  .filter-bar .filter-extra { display: none; grid-column: 1/-1; }
  .filter-bar .filter-extra.expanded { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,8.6rem),1fr)); gap: .5rem; }
  .filter-bar :deep(.p-select) { min-width: 0; max-width: 100%; }
  .filter-reset { justify-self: start; grid-column: 1/-1; padding-block: .2rem; }
}
@media (max-width: 380px) {
  .filter-toggle { padding-inline: .5rem; gap: .25rem; }
}
</style>
