<script setup lang="ts">
import { Eye, EyeOff } from '@lucide/vue'
import { useShowPlanned } from '../../composables/useShowPlanned'

const { showPlanned } = useShowPlanned()
</script>

<template>
  <button
    type="button"
    class="wt-visibility"
    :aria-label="$t('showPlanned')"
    :aria-pressed="showPlanned"
    :title="$t('extendChartsWithRecordedFutureEntries')"
    @click="showPlanned = !showPlanned"
  >
    <Eye v-if="showPlanned" aria-hidden="true" />
    <EyeOff v-else aria-hidden="true" />
    <span class="visibility-label">{{ $t('showPlanned') }}</span>
    <span class="visibility-short">{{ $t('plannedLabel') }}</span>
  </button>
</template>
