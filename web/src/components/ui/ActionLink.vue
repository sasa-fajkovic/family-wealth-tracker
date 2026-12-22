<script setup lang="ts">
import { useLink, type RouteLocationRaw } from 'vue-router'
import { useActionDialog } from '../../composables/useActionDialog'

const props = defineProps<{ to: RouteLocationRaw }>()
const { href, navigate } = useLink(props)
const { open } = useActionDialog()

function activate(event: MouseEvent) {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (open(props.to, event.currentTarget as HTMLElement)) event.preventDefault()
  else void navigate(event)
}
</script>

<template>
  <a :href="href" @click="activate"><slot /></a>
</template>
