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
    :aria-label="$t('futureEntries')"
    :aria-pressed="showPlanned"
    :disabled="props.disabled"
    :aria-describedby="props.descriptionId"
    :title="$t('extendChartsWithRecordedFutureEntries')"
    @click="showPlanned = !showPlanned"
  >
    <Eye v-if="showPlanned" aria-hidden="true" />
    <EyeOff v-else aria-hidden="true" />
    <span :class="{ 'visibility-label': compact }">{{ $t('futureEntries') }}</span>
    <span v-if="compact" class="visibility-short">{{ $t('future') }}</span>
  </button>
</template>
