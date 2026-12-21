<script setup lang="ts">
import { Eye, EyeOff } from '@lucide/vue'
import { useShowPlanned } from '../../composables/useShowPlanned'

const props = defineProps<{ disabled?: boolean; descriptionId?: string; compact?: boolean }>()
const { showPlanned } = useShowPlanned()
</script>

<template>
  <button
    type="button"
    class="wt-visibility"
    :aria-pressed="showPlanned"
    :disabled="props.disabled"
    :aria-describedby="props.descriptionId"
    title="Extend charts with recorded future entries"
    @click="showPlanned = !showPlanned"
  >
    <Eye v-if="showPlanned" aria-hidden="true" />
    <EyeOff v-else aria-hidden="true" />
    <span>Future<span :class="{ 'visibility-label': compact }"> entries</span></span>
  </button>
</template>
