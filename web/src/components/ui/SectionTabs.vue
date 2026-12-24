<script setup lang="ts">
import { useMonthLink } from '../../composables/chosenMonth'
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { sectionOf } from '../../router/sections'

const monthLink = useMonthLink()
const route = useRoute()
const section = computed(() => sectionOf(route.path))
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
    <RouterLink v-for="tab in section.tabs" :key="tab.path" :to="tab.anyMonth ? tab.path : monthLink(tab.path)" custom v-slot="{ href, navigate }">
      <a :href="href" :aria-current="route.path === tab.path ? 'page' : undefined" @click="navigate">{{ tab.label }}</a>
    </RouterLink>
  </nav>
</template>
