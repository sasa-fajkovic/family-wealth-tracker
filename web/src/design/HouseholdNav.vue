<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from 'primevue/dialog'
import {
  Banknote, CalendarDays, ChartNoAxesCombined, CirclePlus, House, Landmark, LogOut,
  Menu, Moon, PiggyBank, Plus, ReceiptText, Search, Sun, Tags, UserRoundPlus, Users, Wallet,
} from '@lucide/vue'
import { useTheme } from '../composables/useTheme'
import { sectionOf } from '../router/sections'
import { usePlanningMonth } from '../composables/useBudgetMonth'
import Mark from './Mark.vue'
import { useMonthLink } from './month'

const route = useRoute()
const router = useRouter()
const { theme, toggle } = useTheme()
const night = computed(() => theme.value === 'dark')
const themeLabel = computed(() => night.value ? 'Switch to light mode' : 'Switch to dark mode')
const dialog = ref<'new' | 'menu'>()
const query = ref('')
const section = computed(() => sectionOf(route.path))
const { month } = usePlanningMonth()
const primary = [
  { path: '/', label: 'Home', icon: House },
  { path: '/budget', label: 'Budget', icon: Wallet },
  { path: '/monthly-update', label: 'Balances', icon: Landmark },
  { path: '/analytics', label: 'Insights', icon: ChartNoAxesCombined },
  { path: '/admin', label: 'Household', icon: Users },
]
const destination = useMonthLink(true)
const tasks = computed(() => [
  { label: 'Income', detail: 'Add to the monthly plan', icon: Banknote, path: '/budget?month=' + month.value + '&add=income' },
  { label: 'Cost', detail: 'Bills and everyday spending', icon: ReceiptText, path: '/budget?month=' + month.value + '&add=cost' },
  { label: 'Pocket', detail: 'Set money aside', icon: PiggyBank, path: '/budget?month=' + month.value + '&add=pocket' },
  { label: 'One-off item', detail: 'Just this month', icon: CirclePlus, path: '/budget?month=' + month.value + '&add=once' },
  { label: 'Cost category', detail: 'Group bills and expenses', icon: Tags, path: '/budget?month=' + month.value + '&add=category' },
  { label: 'Income category', detail: 'Group planned income', icon: Tags, path: '/budget?month=' + month.value + '&add=income-category' },
  { label: 'Update balances', detail: 'Enter monthly amounts', icon: CalendarDays, path: '/monthly-update?month=' + month.value },
  { label: 'Asset', detail: 'Account, home or investment', icon: Landmark, path: '/admin?view=assets&add=1' },
  { label: 'Debt', detail: 'Loan or credit card', icon: ReceiptText, path: '/admin?view=debts&add=1' },
  { label: 'Income source', detail: 'Track actual income', icon: Wallet, path: '/admin?view=income&add=1' },
  { label: 'Person', detail: 'Join the household', icon: UserRoundPlus, path: '/admin?view=people&add=1' },
])
const choices = computed(() => tasks.value.filter(t => (t.label + ' ' + t.detail).toLowerCase().includes(query.value.toLowerCase().trim())))
function go(path: string) {
  dialog.value = undefined
  void router.push(destination(path))
}
function command(event: KeyboardEvent) {
  if ((!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'k') return
  if (document.querySelector('[aria-modal="true"]') && !dialog.value) return
  event.preventDefault()
  dialog.value = dialog.value === 'new' ? undefined : 'new'
}
watch(dialog, () => { query.value = '' })
watch(() => route.fullPath, () => { dialog.value = undefined })
onMounted(() => window.addEventListener('keydown', command))
onUnmounted(() => window.removeEventListener('keydown', command))
</script>

<template>
  <header class="house-nav">
    <RouterLink class="house-brand" :to="destination('/')" aria-label="WealthTrack home"><Mark /><span>WealthTrack</span></RouterLink>
    <button class="house-add" aria-label="Quick add" title="Quick add (⌘ K or Ctrl K)" @click="dialog = 'new'">
      <Plus /><span>Add</span>
    </button>
    <nav aria-label="Primary">
      <RouterLink v-for="link in primary" :key="link.path" :to="destination(link.path)" custom v-slot="{ href, navigate }">
        <a :href="href" :aria-current="section?.path === link.path ? 'page' : undefined" @click="navigate">
          <component :is="link.icon" aria-hidden="true" /><span>{{ link.label }}</span>
        </a>
      </RouterLink>
    </nav>
    <div class="house-nav-tools">
      <button :title="themeLabel" :aria-label="themeLabel" @click="toggle"><Sun v-if="night" /><Moon v-else /></button>
      <form method="post" action="/logout"><button type="submit" title="Sign out" aria-label="Sign out"><LogOut /></button></form>
      <button class="house-menu-toggle" aria-label="All pages" @click="dialog = 'menu'"><Menu /></button>
    </div>
  </header>
  <nav class="house-dock" aria-label="Primary">
    <RouterLink v-for="link in primary" :key="link.path" :to="destination(link.path)" custom v-slot="{ href, navigate }">
      <a :href="href" :aria-current="section?.path === link.path ? 'page' : undefined" @click="navigate">
        <component :is="link.icon" aria-hidden="true" />{{ link.label === 'Household' ? 'Manage' : link.label }}
      </a>
    </RouterLink>
  </nav>

  <Dialog :visible="!!dialog" :draggable="false" :header="dialog === 'new' ? 'Quick add' : 'All pages'"
    :dismissable-mask="true" modal class="house-chooser" @update:visible="!$event && (dialog = undefined)">
    <template v-if="dialog === 'new'">
      <label class="house-find">
        <Search aria-hidden="true" /><input v-model="query" autofocus aria-label="Find an action" placeholder="What would you like to add?" @keydown.enter.prevent="choices[0] && go(choices[0].path)">
      </label>
      <div class="house-action-grid">
        <button v-for="task in choices" :key="task.path" @click="go(task.path)">
          <component :is="task.icon" aria-hidden="true" /><span>{{ task.label }}<small>{{ task.detail }}</small></span>
        </button>
      </div>
      <p v-if="!choices.length" role="status">No matching actions.</p>
    </template>
    <div v-else class="house-action-grid">
      <button v-for="link of primary" :key="link.path" @click="go(link.path)"><component :is="link.icon" aria-hidden="true" />{{ link.label }}</button>
      <form method="post" action="/logout"><button type="submit"><LogOut />Sign out</button></form>
    </div>
  </Dialog>
</template>
