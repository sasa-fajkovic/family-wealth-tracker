<script setup lang="ts">
import DangerConfirm from './components/ui/DangerConfirm.vue'
import { provideDangerConfirm } from './composables/useDangerConfirm'
import HouseholdNav from './design/HouseholdNav.vue'
import { failedPage } from './router'

const { question, answer } = provideDangerConfirm()
</script>

<template>
  <div class="min-h-screen house-shell" data-navigation="top">
    <HouseholdNav />
    <p v-if="failedPage" role="alert" class="wt-card mx-auto my-3 max-w-lg p-4 text-center">
      Couldn’t load that page. <a :href="failedPage" class="font-medium underline">Reload and try again</a>
    </p>
    <RouterView />
    <DangerConfirm v-if="question" :question="question" @answer="answer" />
  </div>
</template>
