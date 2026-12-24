<script setup lang="ts">
import { useRoute } from 'vue-router'
import Projections from '../projections/Projections.vue'
import IdeaProjections from './IdeaProjections.vue'
import { useIdea } from './ideas'
import OneTimeline from './OneTimeline.vue'
import WealthPage from './WealthPage.vue'

const idea = useIdea()
const route = useRoute()
</script>

<template>
  <Projections v-if="!idea || route.query.view === 'planning'" />
  <WealthPage v-else-if="idea === 3" class="forecast-page"><OneTimeline view="projections" /></WealthPage>
  <IdeaProjections v-else :idea="idea" />
</template>
