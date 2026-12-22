<script setup lang="ts">
import { onScopeDispose, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Check } from '@lucide/vue'
import { lastSaved, type Saved } from '../../composables/useBudgetMonth'

const visibleFor = 8000
const route = useRoute()
const shown = shallowRef<Saved>()
let timer: ReturnType<typeof setTimeout> | undefined
function show(saved?: Saved) {
  clearTimeout(timer)
  shown.value = saved
  if (saved) timer = setTimeout(show, visibleFor)
}
watch(lastSaved, saved => show(saved?.movedIn || route.path !== '/budget' ? saved : undefined))
watch(() => route.fullPath, () => show())
onScopeDispose(() => clearTimeout(timer))
</script>

<template>
  <div class="saved-note" role="status">
    <p v-if="shown">
      <Check aria-hidden="true" /><span>{{ shown.note || $t('saved') }}</span>
      <RouterLink v-if="shown.movedIn" :to="{ path: '/ledger', query: { month: shown.movedIn, show: 'moves' } }">{{ $t('viewMove') }}</RouterLink>
    </p>
  </div>
</template>

<style scoped>
.saved-note { position: fixed; z-index: 20; left: 50%; bottom: calc(var(--wt-bottom-bar) + 4.4rem); width: max-content; max-width: calc(100vw - 2rem); transform: translateX(-50%); pointer-events: none; }
p { display: flex; align-items: center; gap: .6rem; padding: .7rem 1.1rem; border-radius: 1.2rem; background: var(--wt-text); color: var(--wt-surface); box-shadow: 0 6px 24px #10182440; font-size: .88rem; font-variant-numeric: tabular-nums; pointer-events: auto; }
span { min-width: 0; overflow-wrap: anywhere; }
svg { flex: none; width: 1rem; height: 1rem; }
a { flex: none; padding: .3rem .2rem; font-weight: 650; text-decoration: underline; text-underline-offset: .2em; }
@media (prefers-reduced-motion: no-preference) {
  p { animation: rise .2s ease-out; }
}
@keyframes rise { from { opacity: 0; transform: translateY(.5rem); } }
</style>
