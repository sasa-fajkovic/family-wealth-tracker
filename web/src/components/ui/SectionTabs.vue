<script setup lang="ts">
import { useMonthLink } from '../../composables/chosenMonth'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { aimed } from '../../router/pages'
import { sectionOf } from '../../router/sections'
import PageLink from './PageLink.vue'

const monthLink = useMonthLink()
const route = useRoute()
const section = computed(() => sectionOf(route.path))
const chosen = computed(() => section.value?.tabs.find(tab => tab.path === aimed.value?.path)?.path ?? route.path)
const bar = ref<HTMLElement>()

onMounted(() => {
  const active = bar.value?.querySelector<HTMLElement>('[aria-current]')
  if (!bar.value || !active) return
  const offset = active.getBoundingClientRect().left - bar.value.getBoundingClientRect().left
  bar.value.scrollLeft += offset - (bar.value.clientWidth - active.offsetWidth) / 2
})
</script>

<template>
  <nav v-if="section?.tabs.length" ref="bar" class="wt-section-tabs" :aria-label="$t('sectionViews', {name: section.label})">
    <PageLink v-for="tab in section.tabs" :key="tab.path" :to="tab.anyMonth ? tab.path : monthLink(tab.path)" :current="route.path === tab.path" :chosen="chosen === tab.path">{{ tab.label }}</PageLink>
  </nav>
</template>
