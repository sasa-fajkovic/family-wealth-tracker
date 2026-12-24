<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { useMonthLink } from './month'
import { computed } from 'vue'
import { ArrowRight, Plus } from '@lucide/vue'
import SectionTabs from '../components/ui/SectionTabs.vue'
import IdeaSwitch from './wealth/IdeaSwitch.vue'

const props = defineProps<{ view: 'wealth' | 'income' | 'projections' }>()
const description = {
  wealth: { link: '/monthly-update', action: tr('updateBalances') },
  income: { link: '/admin?view=income&add=1', action: tr('addIncomeSource') },
  projections: { link: '/admin?view=categories', action: tr('manageRates') },
}
const monthLink = useMonthLink()
const page = computed(() => description[props.view])
</script>

<template>
  <header class="house-title insight-heading" :class="view">
    <h1 class="wt-page-title">{{ $t(view === 'income' ? 'budget' : 'wealth') }}</h1>
    <SectionTabs />
    <IdeaSwitch v-if="view !== 'income' && $route.query.view !== 'planning'" />
    <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink(page.link)">
      <Plus v-if="view === 'income'" />{{ page.action }}<ArrowRight v-if="view !== 'income'" aria-hidden="true" />
    </ActionLink>
  </header>
</template>
