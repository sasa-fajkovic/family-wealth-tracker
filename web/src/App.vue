<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { provideActionDialog } from './composables/useActionDialog'
import DangerConfirm from './components/ui/DangerConfirm.vue'
import { provideDangerConfirm } from './composables/useDangerConfirm'
import HouseholdNav from './design/HouseholdNav.vue'
import { failedPage } from './router'

const BudgetActionDialog = defineAsyncComponent(() => import('./components/budget/BudgetActionDialog.vue'))
const CreateItemDialog = defineAsyncComponent(() => import('./components/admin/CreateItemDialog.vue'))
const { action, close } = provideActionDialog()
const { question, answer } = provideDangerConfirm()
</script>

<template>
  <div class="min-h-screen house-shell" data-navigation="top">
    <HouseholdNav />
    <p v-if="failedPage" role="alert" class="wt-card mx-auto my-3 max-w-lg p-4 text-center">
      {{ $t('couldnTLoadThatPage') }} <a :href="failedPage" class="font-medium underline">{{ $t('reloadAndTryAgain') }}</a>
    </p>
    <RouterView />
    <BudgetActionDialog v-if="action?.kind === 'budget'" :action="action" @close="close" />
    <CreateItemDialog v-else-if="action" :action="action" @close="close" />
    <DangerConfirm v-if="question" :question="question" @answer="answer" />
  </div>
</template>
