<script setup lang="ts">
import { useMonthLink } from './month'
import { computed } from 'vue'
import { ArrowUpRight, Plus } from '@lucide/vue'
import SectionTabs from '../components/ui/SectionTabs.vue'

const props = defineProps<{ view: 'wealth' | 'income' | 'projections' }>()
const description = {
  wealth: { title: 'Wealth', link: '/monthly-update', action: 'Update balances' },
  income: { title: 'Income', link: '/admin?view=income&add=1', action: 'Add income source' },
  projections: { title: 'Projections', link: '/admin?view=categories', action: 'Manage rates' },
}
const monthLink = useMonthLink()
const page = computed(() => description[props.view])
</script>

<template>
  <header class="house-title insight-heading">
    <div>
      <h1 class="wt-page-title">{{ page.title }}</h1>
    </div>
    <SectionTabs />
    <RouterLink class="wt-link-button wt-link-button-secondary" :to="monthLink(page.link)">
      <Plus v-if="view === 'income'" /><ArrowUpRight v-else />{{ page.action }}
    </RouterLink>
  </header>
</template>