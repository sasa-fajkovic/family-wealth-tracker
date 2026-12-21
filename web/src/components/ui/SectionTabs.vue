<script setup lang="ts">
import { useMonthLink } from '../../design/month'
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { sectionOf, sectionTarget } from '../../router/sections'

const monthLink = useMonthLink()
const route = useRoute()
const section = computed(() => sectionOf(route.path))
</script>

<template>
  <nav v-if="section?.tabs.length" class="wt-section-tabs" :aria-label="$t('sectionViews', {name: section.label})">
    <RouterLink v-for="tab in section.tabs" :key="tab.path" :to="monthLink(sectionTarget(section, tab.path, route.query))" custom v-slot="{ href, navigate }">
      <a :href="href" :aria-current="route.path === tab.path ? 'page' : undefined" @click="navigate">{{ tab.label }}</a>
    </RouterLink>
  </nav>
</template>
