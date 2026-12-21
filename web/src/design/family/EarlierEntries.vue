<script setup lang="ts">
import { ref, watch } from 'vue'
import { ArrowDown, RotateCw } from '@lucide/vue'

const props = defineProps<{ shown: number; total: number; loading: boolean; error: string | null }>()
const emit = defineEmits<{ more: []; top: [] }>()
const trigger = ref<HTMLElement>()

watch([trigger, () => props.loading, () => props.error, () => props.shown], ([button, loading, error], _, cleanup) => {
  if (!button || loading || error || !('IntersectionObserver' in window)) return
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) emit('more')
  }, { rootMargin: '0px 0px 480px' })
  observer.observe(button)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
</script>

<template>
  <div class="history-end">
    <span v-if="error" role="alert">{{ error }}</span>
    <span v-else role="status">{{ shown }} {{ $t('of') }} {{ total }} {{ $t('entries') }}</span>
    <button v-if="error || shown < total" ref="trigger" class="wt-link-button wt-link-button-secondary" :disabled="loading" type="button" @click="emit('more')">
      <component :is="error ? RotateCw : ArrowDown" :size="16" aria-hidden="true" />
      {{ loading ? $t('loadingLabel') : error ? $t('retry') : $t('loadEarlierEntries') }}
    </button>
    <button v-else type="button" class="wt-link-button wt-link-button-secondary" @click="$emit('top')">{{ $t('backToTop') }}</button>
  </div>
</template>

<style scoped>
.history-end { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .75rem; padding-block: 1.5rem; color: var(--wt-text-muted); font-size: .85rem; }
.history-end [role=alert] { color: var(--wt-danger); }
.history-end .wt-link-button { font-size: .88rem; }
</style>
