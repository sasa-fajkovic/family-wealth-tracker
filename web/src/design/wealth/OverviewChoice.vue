<script setup lang="ts">
import AnalyticsPage from '../../pages/AnalyticsPage.vue'
import IdeaOverview from './IdeaOverview.vue'
import { useIdea } from './ideas'
import OneTimeline from './OneTimeline.vue'
import WealthPage from './WealthPage.vue'

const idea = useIdea()
</script>

<template>
  <AnalyticsPage v-if="!idea" />
  <WealthPage v-else-if="idea === 3"><OneTimeline view="overview" /></WealthPage>
  <IdeaOverview v-else :idea="idea" />
</template>
