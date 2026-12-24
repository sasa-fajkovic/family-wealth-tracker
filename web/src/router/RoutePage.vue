<script setup lang="ts">
import { provide } from 'vue'
import { routeLocationKey, START_LOCATION, type RouteLocationNormalizedLoaded } from 'vue-router'

const props = defineProps<{ route: RouteLocationNormalizedLoaded; beside: boolean }>()
const own = {} as RouteLocationNormalizedLoaded
for (const key of Object.keys(START_LOCATION) as (keyof RouteLocationNormalizedLoaded)[]) {
  Object.defineProperty(own, key, { enumerable: true, get: () => props.route[key] })
}
provide(routeLocationKey, own)
</script>

<template>
  <div :class="beside ? 'page-beside' : 'page-here'" :inert="beside"><RouterView :route="route" /></div>
</template>
