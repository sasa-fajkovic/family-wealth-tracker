<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { Copy, FileSpreadsheet, CalendarRange } from '@lucide/vue'
import Popover from 'primevue/popover'
import type { MonthOrigin } from '../../types/budget'
import { formatMonth } from '../../utils/format'

const props = defineProps<{ origin: MonthOrigin }>()
const overlay = ref<InstanceType<typeof Popover>>()
const open = ref(false)
const id = useId()
const label = computed(() => {
  const origin = props.origin
  if (origin.kind === 'copy') return 'From ' + formatMonth(origin.from)
  return origin.kind === 'estimate' ? 'Modelled' : 'Imported'
})
</script>

<template>
  <button type="button" class="plan-source" :aria-expanded="open" :aria-controls="id" aria-haspopup="dialog"
    :aria-label="label + ' · How this budget started'" @click="overlay?.toggle($event)">
    <Copy v-if="origin.kind === 'copy'" />
    <CalendarRange v-else-if="origin.kind === 'estimate'" />
    <FileSpreadsheet v-else />
    {{ label }}
  </button>
  <Popover :id="id" ref="overlay" aria-label="How this budget started" @show="open = true" @hide="open = false">
    <div class="plan-source-detail">
      <strong>How this budget started</strong>
      <p v-if="origin.kind === 'copy'">
        Copied from {{ formatMonth(origin.from) }}.
        {{ origin.carry ? 'Recurring items and pocket targets were carried forward.' : 'The copy applied to this month only.' }}
      </p>
      <p v-else>{{ origin.detail }}</p>
    </div>
  </Popover>
</template>

<style scoped>
.plan-source {
  display: inline-flex; align-items: center; justify-content: center; gap: .35rem; padding: .3rem .6rem;
  font-size: .79rem; line-height: 1.4; font-weight: 600; white-space: nowrap; border-radius: 2rem;
  color: inherit; background: color-mix(in srgb, currentColor 7%, transparent);
}
.plan-source:hover, .plan-source[aria-expanded=true] { background: color-mix(in srgb, currentColor 14%, transparent); }
.plan-source svg { width: .9rem; height: .9rem; }
.plan-source-detail { width: min(18rem, 76vw); color: var(--wt-text); font-size: .9rem; line-height: 1.5; overflow-wrap: anywhere; }
.plan-source-detail p { color: var(--wt-text-muted); margin-top: .3rem; }
@media (pointer: coarse) { .plan-source { min-height: 2.25rem; } }
</style>
