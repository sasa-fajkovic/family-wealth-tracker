<script setup lang="ts">
import { tr } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from 'primevue/dialog'
import {
  ArrowLeftRight, Banknote, CalendarDays, ChartNoAxesCombined, CreditCard, House, Landmark, LogOut,
  Menu, Moon, PiggyBank, Plus, ReceiptText, Sun, Users, Wallet,
} from '@lucide/vue'
import { useTheme } from '../composables/useTheme'
import { sectionOf } from '../router/sections'
import { usePlanningMonth } from '../composables/useBudgetMonth'
import Mark from './Mark.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { useMonthLink } from './month'
import { usePageSwipe } from './pageSwipe'

const { open } = useActionDialog()
const quickAdd = ref<HTMLButtonElement>()
const route = useRoute()
const router = useRouter()
const { theme, toggle } = useTheme()
const night = computed(() => theme.value === 'dark')
const themeLabel = computed(() => night.value ? tr('switchToLightMode') : tr('switchToDarkMode'))
const dialog = ref<'new' | 'menu'>()
const section = computed(() => sectionOf(route.path))
const { month } = usePlanningMonth()
const primary = [
  { path: '/', label: tr('home'), icon: House },
  { path: '/budget', label: tr('budget'), icon: Wallet },
  { path: '/analytics', label: tr('wealth'), icon: ChartNoAxesCombined },
  { path: '/admin', label: tr('household'), icon: Users },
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
  dialog.value = undefined
  const to = destination(path)
  if (!open(to, quickAdd.value)) void router.push(to)
}
function command(event: KeyboardEvent) {
  if ((!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'k') return
  if (document.querySelector('[aria-modal="true"]') && !dialog.value) return
  event.preventDefault()
  dialog.value = dialog.value === 'new' ? undefined : 'new'
}
watch(() => route.fullPath, () => { dialog.value = undefined })
onMounted(() => window.addEventListener('keydown', command))
onUnmounted(() => window.removeEventListener('keydown', command))
</script>

<template>
  <header class="house-nav">
    <RouterLink class="house-brand" :to="destination('/')" :aria-label="$t('wealthtrackHome')"><Mark /><span>{{ $t('wealthtrack') }}</span></RouterLink>
    <button ref="quickAdd" class="house-add" :aria-label="$t('quickAdd')" :title="$t('quickAddKOrCtrlK')" @click="dialog = 'new'">
      <Plus /><span>{{ $t('add') }}</span>
    </button>
    <nav :aria-label="$t('primary')">
      <RouterLink v-for="link in primary" :key="link.path" :to="destination(link.path)" custom v-slot="{ href, navigate }">
        <a :href="href" :aria-current="section?.path === link.path ? 'page' : undefined" @click="navigate">
          <component :is="link.icon" aria-hidden="true" /><span>{{ link.label }}</span>
        </a>
      </RouterLink>
    </nav>
    <div class="house-nav-tools">
      <button :title="themeLabel" :aria-label="themeLabel" @click="toggle"><Sun v-if="night" /><Moon v-else /></button>
      <form method="post" action="/logout"><button type="submit" :title="$t('signOut')" :aria-label="$t('signOut')"><LogOut /></button></form>
      <button class="house-menu-toggle" :aria-label="$t('allPages')" @click="dialog = 'menu'"><Menu /></button>
    </div>
  </header>
  <nav class="house-dock" :aria-label="$t('primary')">
    <RouterLink v-for="link in primary" :key="link.path" :to="destination(link.path)" custom v-slot="{ href, navigate }">
      <a :href="href" :aria-current="section?.path === link.path ? 'page' : undefined" @click="navigate">
        <component :is="link.icon" aria-hidden="true" />{{ link.label }}
      </a>
    </RouterLink>
  </nav>

  <Dialog :visible="!!dialog" :draggable="false" :header="dialog === 'new' ? $t('quickAdd') : $t('allPages')"
    :dismissable-mask="true" modal class="house-chooser" @update:visible="!$event && (dialog = undefined)">
    <div v-if="dialog === 'new'" class="house-action-grid">
      <button v-for="(task, index) in tasks" :key="task.path" :autofocus="index === 0" :aria-label="task.label"
        :aria-describedby="'quick-detail-' + index" @click="go(task.path)">
        <component :is="task.icon" aria-hidden="true" /><span>{{ task.label }}<small :id="'quick-detail-' + index">{{ task.detail }}</small></span>
      </button>
    </div>
    <div v-else class="house-action-grid">
      <button v-for="link of primary" :key="link.path" @click="go(link.path)"><component :is="link.icon" aria-hidden="true" />{{ link.label }}</button>
      <form method="post" action="/logout"><button type="submit"><LogOut />{{ $t('signOut') }}</button></form>
    </div>
  </Dialog>
</template>
