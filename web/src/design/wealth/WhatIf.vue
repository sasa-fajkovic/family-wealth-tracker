<script setup lang="ts">
import { ref } from 'vue'
import { onBeforeRouteUpdate } from 'vue-router'
import { ArrowLeft } from '@lucide/vue'
import PlanningScenario from '../../components/planning/PlanningScenario.vue'
import { useMonthLink } from '../../composables/chosenMonth'
import '../projections/forecast.css'
import WealthPage from './WealthPage.vue'

const monthLink = useMonthLink()
const planner = ref<{ confirmDiscard: () => boolean }>()
onBeforeRouteUpdate(to => to.query.view === 'planning' || planner.value?.confirmDiscard() !== false)
</script>

<template>
  <WealthPage class="what-if">
    <div class="wide-top">
      <RouterLink class="fc-link back" :to="monthLink('/projections')"><ArrowLeft aria-hidden="true" />{{ $t('projections') }}</RouterLink>
      <PlanningScenario ref="planner" />
    </div>
  </WealthPage>
</template>

<style scoped>
.back { margin-bottom: .75rem; }
</style>
