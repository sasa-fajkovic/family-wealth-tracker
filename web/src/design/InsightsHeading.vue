<script setup lang="ts">
import ActionLink from '../components/ui/ActionLink.vue'
import { useMonthLink } from '../composables/chosenMonth'
import { Plus } from '@lucide/vue'
import SectionTabs from '../components/ui/SectionTabs.vue'

const monthLink = useMonthLink()
</script>

<template>
  <header class="house-title insight-heading">
    <h1 class="wt-page-title">{{ $t('budget') }}</h1>
    <SectionTabs />
    <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')"><Plus />{{ $t('addIncomeSource') }}</ActionLink>
  </header>
</template>
