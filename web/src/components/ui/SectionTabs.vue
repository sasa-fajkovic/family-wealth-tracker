<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { sectionOf, sectionTarget } from '../../router/sections'

const route = useRoute()
const section = computed(() => sectionOf(route.path))
</script>

<template>
  <nav v-if="section?.tabs.length" class="wt-section-tabs" :aria-label="`${section.label} views`">
    <RouterLink v-for="tab in section.tabs" :key="tab.path" :to="sectionTarget(section, tab.path, route.query)" custom v-slot="{ href, navigate }">
      <a :href="href" :aria-current="route.path === tab.path ? 'page' : undefined" @click="navigate">{{ tab.label }}</a>
    </RouterLink>
  </nav>
</template>
