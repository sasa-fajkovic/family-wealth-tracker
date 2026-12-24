<script setup lang="ts">
import { useLink, type RouteLocationRaw } from 'vue-router'
import { aim, aimed } from '../../router/pages'

const props = defineProps<{ to: RouteLocationRaw; current: boolean; chosen: boolean }>()
const { href, navigate } = useLink(props)

function lift(event: TouchEvent) {
  const { clientX, clientY } = event.changedTouches[0]
  const under = document.elementFromPoint(clientX, clientY)
  if (aimed.value?.href !== href.value || !(event.currentTarget as Element).contains(under)) return
  event.preventDefault()
  void navigate()
}
</script>

<template>
  <a :href="href" :class="{ chosen }" :aria-current="current ? 'page' : undefined" @pointerdown="aim(to, $event)" @touchend="lift" @click="navigate"><slot /></a>
</template>
