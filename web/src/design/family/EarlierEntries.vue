<script setup lang="ts">
import { ref, watch } from 'vue'
import { ArrowDown } from '@lucide/vue'

const props = defineProps<{ shown: number; total: number }>()
const emit = defineEmits<{ more: []; top: [] }>()
const trigger = ref<HTMLElement>()

watch([trigger, () => props.shown], ([button], _, cleanup) => {
  if (!button || !('IntersectionObserver' in window)) return
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) emit('more')
  }, { rootMargin: '0px 0px 480px' })
  observer.observe(button)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
</script>

<template>
  <div class="history-end">
    <span role="status">{{ shown }} {{ $t('of') }} {{ total }} {{ $t('entries') }}</span>
    <button v-if="shown < total" ref="trigger" class="wt-link-button wt-link-button-secondary" type="button" @click="emit('more')">
      <ArrowDown :size="16" aria-hidden="true" />{{ $t('loadEarlierEntries') }}
    </button>
    <button v-else type="button" class="wt-link-button wt-link-button-secondary" @click="$emit('top')">{{ $t('backToTop') }}</button>
  </div>
</template>

<style scoped>
.history-end { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .75rem; padding-block: 1.5rem; color: var(--wt-text-muted); font-size: .85rem; }
.history-end .wt-link-button { font-size: .88rem; }
</style>
