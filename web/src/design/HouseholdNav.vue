<script setup lang="ts">
import { tr } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from 'primevue/dialog'
import {
  ArrowLeftRight, Banknote, CalendarDays, ChartNoAxesCombined, CreditCard, House, Landmark, LogOut,
  Moon, PiggyBank, Plus, ReceiptText, Sun, Users, Wallet,
} from '@lucide/vue'
import { useTheme } from '../composables/useTheme'
import { aimed, loading } from '../router/pages'
import { sectionOf } from '../router/sections'
import PageLink from '../components/ui/PageLink.vue'
import { usePlanningMonth } from '../composables/useBudgetMonth'
import Mark from './Mark.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { useMonthLink } from '../composables/chosenMonth'
import { usePageSwipe } from './pageSwipe'

const { open } = useActionDialog()
const quickAdd = ref<HTMLButtonElement>()
const route = useRoute()
const router = useRouter()
const { theme, toggle } = useTheme()
const night = computed(() => theme.value === 'dark')
const themeLabel = computed(() => night.value ? tr('switchToLightMode') : tr('switchToDarkMode'))
const dialog = ref(false)
const asked = ref(false)
const section = computed(() => sectionOf(route.path))
const chosen = computed(() => aimed.value ? sectionOf(aimed.value.path) : section.value)
const { month } = usePlanningMonth()
const primary = [
  { path: '/', label: tr('home'), icon: House },
  { path: '/budget', label: tr('budget'), icon: Wallet },
  { path: '/analytics', label: tr('wealth'), icon: ChartNoAxesCombined },
]
const destination = useMonthLink(true)
usePageSwipe(step => {
  const here = primary.findIndex(link => link.path === section.value?.path)
  const next = here < 0 ? undefined : primary[here + step]
  return next && destination(next.path)
})
const tasks = computed(() => [
  { label: tr('income'), detail: tr('moneyComingIn'), icon: Banknote, path: '/budget?month=' + month.value + '&add=income' },
  { label: tr('cost'), detail: tr('billsAndEverydaySpending'), icon: ReceiptText, path: '/budget?month=' + month.value + '&add=cost' },
  { label: tr('pocket'), detail: tr('setMoneyAside'), icon: PiggyBank, path: '/budget?month=' + month.value + '&add=pocket' },
  { label: tr('moveMoney'), detail: tr('betweenPocketsOrSpentFromOne'), icon: ArrowLeftRight, path: '/budget?month=' + month.value + '&add=move' },
  { label: tr('updateBalances'), detail: tr('enterMonthlyAmounts'), icon: CalendarDays, path: '/monthly-update?month=' + month.value },
  { label: tr('asset'), detail: tr('accountHomeOrInvestment'), icon: Landmark, path: '/admin?view=assets&add=1' },
  { label: tr('debt'), detail: tr('loanOrCreditCard'), icon: CreditCard, path: '/admin?view=debts&add=1' },
  { label: tr('incomeSourceLabel'), detail: tr('salaryRentOrSupport'), icon: Wallet, path: '/admin?view=income&add=1' },
])
function go(path: string) {
  dialog.value = false
  const to = destination(path)
  if (!open(to, quickAdd.value)) void router.push(to)
}
function command(event: KeyboardEvent) {
  if ((!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'k') return
  if (document.querySelector('[aria-modal="true"]') && !dialog.value) return
  event.preventDefault()
  if (dialog.value) dialog.value = false
  else asked.value = true
}
watch(() => route.fullPath, () => { dialog.value = false })
watch(() => asked.value && !loading.value, open => {
  if (!open) return
  asked.value = false
  dialog.value = true
}, { flush: 'post' })
onMounted(() => window.addEventListener('keydown', command))
onUnmounted(() => window.removeEventListener('keydown', command))
</script>

<template>
  <header class="house-nav">
    <RouterLink class="house-brand" :to="destination('/')" :aria-label="$t('wealthtrackHome')"><Mark /><span>{{ $t('wealthtrack') }}</span></RouterLink>
    <button ref="quickAdd" class="house-add" :aria-label="$t('quickAdd')" :title="$t('quickAddKOrCtrlK')" @click="asked = true">
      <Plus /><span>{{ $t('add') }}</span>
    </button>
    <nav :aria-label="$t('primary')">
      <PageLink v-for="link in primary" :key="link.path" :to="destination(link.path)" :current="section?.path === link.path" :chosen="chosen?.path === link.path">
        <component :is="link.icon" aria-hidden="true" /><span>{{ link.label }}</span>
      </PageLink>
    </nav>
    <div class="house-nav-tools">
      <PageLink :to="destination('/admin')" :current="section?.path === '/admin'" :chosen="chosen?.path === '/admin'" :title="$t('household')" :aria-label="$t('household')"><Users aria-hidden="true" /></PageLink>
      <button :title="themeLabel" :aria-label="themeLabel" @click="toggle"><Sun v-if="night" /><Moon v-else /></button>
      <form method="post" action="/logout"><button type="submit" :title="$t('signOut')" :aria-label="$t('signOut')"><LogOut /></button></form>
    </div>
  </header>
  <nav class="house-dock" :aria-label="$t('primary')">
    <PageLink v-for="link in primary" :key="link.path" :to="destination(link.path)" :current="section?.path === link.path" :chosen="chosen?.path === link.path">
      <component :is="link.icon" aria-hidden="true" />{{ link.label }}
    </PageLink>
  </nav>

  <Dialog v-model:visible="dialog" :draggable="false" :header="$t('quickAdd')" :dismissable-mask="true" modal class="house-chooser">
    <div class="house-action-grid">
      <button v-for="(task, index) in tasks" :key="task.path" :autofocus="index === 0" :aria-label="task.label"
        :aria-describedby="'quick-detail-' + index" @click="go(task.path)">
        <component :is="task.icon" aria-hidden="true" /><span>{{ task.label }}<small :id="'quick-detail-' + index">{{ task.detail }}</small></span>
      </button>
    </div>
  </Dialog>
</template>
