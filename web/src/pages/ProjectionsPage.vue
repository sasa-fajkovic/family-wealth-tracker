<script setup lang="ts">
import Projections from '../design/wealth/Projections.vue'
import { lazyPart } from '../router'

const WhatIf = lazyPart(() => import('../design/wealth/WhatIf.vue'))
</script>

<template>
  <WhatIf v-if="$route.query.view === 'planning'" />
  <Projections v-else />
</template>
