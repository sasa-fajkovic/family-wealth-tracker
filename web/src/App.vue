<script setup lang="ts">
import { provideActionDialog } from './composables/useActionDialog'
import DangerConfirm from './components/ui/DangerConfirm.vue'
import SavedNote from './components/ui/SavedNote.vue'
import { provideDangerConfirm } from './composables/useDangerConfirm'
import { usePreload } from './composables/usePreload'
import HouseholdNav from './design/HouseholdNav.vue'
import { failedPage, lazyPart } from './router'
import { pages } from './router/pages'
import RoutePage from './router/RoutePage.vue'

const { action, close } = provideActionDialog()
const BudgetActionDialog = lazyPart(() => import('./components/budget/BudgetActionDialog.vue'), close)
const CreateItemDialog = lazyPart(() => import('./components/admin/CreateItemDialog.vue'), close)
const { question, answer } = provideDangerConfirm()
usePreload()
</script>

<template>
  <div class="min-h-screen house-shell">
    <HouseholdNav />
    <p v-if="failedPage" role="alert" class="wt-card mx-auto my-3 max-w-lg p-4 text-center">
      {{ $t('couldnTLoadThatPage') }} <a :href="failedPage" class="font-medium underline">{{ $t('reloadAndTryAgain') }}</a>
    </p>
    <RoutePage v-for="page in pages" :key="page.route.path" v-bind="page" />
    <SavedNote />
    <BudgetActionDialog v-if="action?.kind === 'budget'" :action="action" @close="close" />
    <CreateItemDialog v-else-if="action" :action="action" @close="close" />
    <DangerConfirm v-if="question" :question="question" @answer="answer" />
  </div>
</template>
