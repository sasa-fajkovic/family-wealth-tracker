<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import Projections from '../design/wealth/Projections.vue'

const WhatIf = defineAsyncComponent(() => import('../design/wealth/WhatIf.vue'))
</script>

<template>
  <WhatIf v-if="$route.query.view === 'planning'" />
  <Projections v-else />
</template>
