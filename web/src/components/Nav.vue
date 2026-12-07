<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import Button from 'primevue/button'
import { isMonth } from '../utils/budget'
import { useTheme } from '../composables/useTheme'

const { theme, toggle } = useTheme()
const route = useRoute()

const open = ref(false)
const menuRef = ref<HTMLElement | null>(null)

function handleOutsideClick(e: MouseEvent) {
  if (open.value && menuRef.value && !menuRef.value.contains(e.target as Node)) {
    open.value = false
  }
}

function handleEscape(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false
}

// Close mobile menu on any route change (covers programmatic and link navigation)
watch(() => route.path, () => { open.value = false })

onMounted(() => {
  document.addEventListener('mousedown', handleOutsideClick)
  document.addEventListener('keydown', handleEscape)
})
onUnmounted(() => {
  document.removeEventListener('mousedown', handleOutsideClick)
  document.removeEventListener('keydown', handleEscape)
})

const links = [
  { to: '/', label: 'Dashboard', exact: true },
  { to: '/budget', label: 'Budget', exact: false },
  { to: '/calendar', label: 'Calendar', exact: false },
  { to: '/review', label: 'Review', exact: false },
  { to: '/receipts', label: 'Receipts', exact: false },
  { to: '/analytics', label: 'Analytics', exact: false },
  { to: '/income', label: 'Income', exact: false },
  { to: '/projections', label: 'Projections', exact: false },
  { to: '/monthly-update', label: 'Monthly Update', exact: false },
  { to: '/admin', label: 'Admin', exact: false },
]

function destination(path: string) {
  const planning = ['/budget', '/calendar', '/review']
  if (planning.includes(path) && planning.includes(route.path) && isMonth(route.query.month)) {
    return { path, query: { month: route.query.month } }
  }
  return path
}

const themeLabel = (t: string) => t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'

</script>

<template>
  <!-- wt-nav applies safe-area-inset-left/right for notched devices -->
  <nav
    ref="menuRef"
    class="wt-nav sticky top-0 z-30 h-14 flex items-center justify-between"
  >
    <RouterLink
      to="/"
      class="wordmark"
    >WealthTrack</RouterLink>

    <!-- Desktop nav -->
    <div class="hidden xl:flex items-center h-full gap-1">
      <RouterLink
        v-for="link in links"
        :key="link.to"
        :to="destination(link.to)"
        :end="link.exact"
        custom
        v-slot="{ href, navigate, isActive, isExactActive }"
      >
        <a
          :href="href"
          :aria-current="(link.exact ? isExactActive : isActive) ? 'page' : undefined"
          class="nav-link"
          @click="navigate"
        >
          {{ link.label }}
        </a>
      </RouterLink>

      <!-- 44px touch target for theme toggle (WCAG 2.5.5) -->
      <button
        class="wt-touch-target border-0 bg-transparent cursor-pointer rounded transition-colors"
        :class="theme === 'dark' ? 'text-zinc-400 hover:text-zinc-100' : 'text-gray-500 hover:text-gray-900'"
        :aria-label="themeLabel(theme)"
        @click="toggle"
      >
        <span :class="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" />
      </button>
    </div>

    <!-- Mobile controls: theme toggle + hamburger, both 44px -->
    <div class="flex xl:hidden items-center gap-1">
      <button
        class="wt-touch-target border-0 bg-transparent cursor-pointer rounded"
        :class="theme === 'dark' ? 'text-zinc-400' : 'text-gray-500'"
        :aria-label="themeLabel(theme)"
        @click="toggle"
      >
        <span :class="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" />
      </button>
      <Button
        :icon="open ? 'pi pi-times' : 'pi pi-bars'"
        text
        :aria-label="open ? 'Close navigation menu' : 'Open navigation menu'"
        :aria-expanded="open"
        aria-controls="mobile-navigation"
        class="wt-touch-target"
        @click="open = !open"
      />
    </div>

    <!-- Mobile dropdown; wt-nav-menu adds safe-area bottom padding -->
    <div
      v-if="open"
      id="mobile-navigation"
      class="wt-nav-menu absolute top-14 left-0 right-0 z-50 flex flex-col py-2"
    >
      <RouterLink
        v-for="link in links"
        :key="link.to"
        :to="destination(link.to)"
        :end="link.exact"
        custom
        v-slot="{ href, navigate, isActive, isExactActive }"
      >
        <a
          :href="href"
          :aria-current="(link.exact ? isExactActive : isActive) ? 'page' : undefined"
          class="nav-link mobile-link"
          @click="(event) => { navigate(event); open = false }"
        >
          {{ link.label }}
        </a>
      </RouterLink>
    </div>
  </nav>
</template>


<style scoped>
.wt-nav, .wt-nav-menu { background: var(--wt-surface); border-bottom: 1px solid var(--wt-surface-border); }
.wordmark { color: var(--wt-text); font-size: 1.15rem; font-weight: 720; letter-spacing: -.055em; }
.nav-link {
  display: inline-flex;
  align-items: center;
  height: 100%;
  padding-inline: .65rem;
  border-block: 2px solid transparent;
  color: var(--wt-text-muted);
  font-size: .8125rem;
  font-weight: 550;
}
.nav-link:hover { color: var(--wt-text); background: var(--wt-hover); }
.nav-link[aria-current="page"] { color: var(--wt-text); border-bottom-color: var(--wt-accent); }
.wt-nav-menu { max-height: calc(100dvh - 3.5rem); overflow-y: auto; }
.mobile-link { min-height: 44px; height: auto; padding-inline: 1.25rem; border: 0; border-left: 3px solid transparent; }
.mobile-link[aria-current="page"] { border-color: var(--wt-accent); background: var(--wt-selected); }
</style>
