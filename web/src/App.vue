<script setup lang="ts">
import { defineAsyncComponent, type Component } from 'vue'
import { provideActionDialog } from './composables/useActionDialog'
import DangerConfirm from './components/ui/DangerConfirm.vue'
import SavedNote from './components/ui/SavedNote.vue'
import { provideDangerConfirm } from './composables/useDangerConfirm'
import HouseholdNav from './design/HouseholdNav.vue'
import router, { failedPage, recoverLoad } from './router'

const { action, close } = provideActionDialog()
const BudgetActionDialog = dialog(() => import('./components/budget/BudgetActionDialog.vue'))
const CreateItemDialog = dialog(() => import('./components/admin/CreateItemDialog.vue'))
const { question, answer } = provideDangerConfirm()

function dialog<T extends Component>(load: () => Promise<{ default: T }>) {
  return defineAsyncComponent(async () => {
    failedPage.value = undefined
    try {
      return (await load()).default
    } catch (error) {
      close()
      void recoverLoad(error as Error, router.currentRoute.value.fullPath)
      throw error
    }
  })
}
</script>

<template>
  <div class="min-h-screen house-shell" data-navigation="top">
    <HouseholdNav />
    <p v-if="failedPage" role="alert" class="wt-card mx-auto my-3 max-w-lg p-4 text-center">
      {{ $t('couldnTLoadThatPage') }} <a :href="failedPage" class="font-medium underline">{{ $t('reloadAndTryAgain') }}</a>
    </p>
    <RouterView />
    <SavedNote />
    <BudgetActionDialog v-if="action?.kind === 'budget'" :action="action" @close="close" />
    <CreateItemDialog v-else-if="action" :action="action" @close="close" />
    <DangerConfirm v-if="question" :question="question" @answer="answer" />
  </div>
</template>
