<script setup lang="ts">
import { useLink, type RouteLocationRaw } from 'vue-router'
import { aim } from '../../router/pages'

const props = defineProps<{ to: RouteLocationRaw; current: boolean; chosen: boolean }>()
const { href, navigate } = useLink(props)
</script>

<template>
  <a :href="href" :class="{ chosen }" :aria-current="current ? 'page' : undefined" @pointerdown="aim(to, $event)" @click="navigate"><slot /></a>
</template>
