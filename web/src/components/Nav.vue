<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ChartLine, House, Scale, Settings, Wallet } from '@lucide/vue'
import { useTheme } from '../composables/useTheme'
import { sectionOf, sections, sectionTarget } from '../router/sections'

const { theme, toggle } = useTheme()
const route = useRoute()

const icons: Record<string, typeof House> = { Home: House, Budget: Wallet, Balances: Scale, Analytics: ChartLine, Admin: Settings }
const current = computed(() => sectionOf(route.path))
const links = computed(() => sections.map(section => ({
  label: section.label,
  icon: icons[section.label],
  active: current.value === section,
  to: current.value === section ? sectionTarget(section, section.path, route.query) : section.path,
})))

const themeLabel = computed(() => theme.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode')
</script>

<template>
  <header class="wt-nav sticky top-0 z-30 h-14 flex items-center gap-6">
    <RouterLink to="/" class="wordmark">WealthTrack</RouterLink>
    <nav aria-label="Primary" class="top-links">
      <RouterLink v-for="link in links" :key="link.label" :to="link.to" custom v-slot="{ href, navigate }">
        <a :href="href" :aria-current="link.active ? 'page' : undefined" class="nav-link" @click="navigate">{{ link.label }}</a>
      </RouterLink>
    </nav>
    <div class="ml-auto flex items-center gap-1">
      <button
        type="button"
        class="theme-toggle wt-touch-target rounded"
        :aria-label="themeLabel"
        @click="toggle"
      >
        <span :class="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" aria-hidden="true" />
      </button>
      <form method="post" action="/logout" class="flex">
        <button type="submit" class="theme-toggle wt-touch-target rounded" aria-label="Sign out" title="Sign out">
          <span class="pi pi-sign-out" aria-hidden="true" />
        </button>
      </form>
    </div>
  </header>
  <nav aria-label="Primary" class="wt-bottom-nav">
    <RouterLink v-for="link in links" :key="link.label" :to="link.to" custom v-slot="{ href, navigate }">
      <a :href="href" :aria-current="link.active ? 'page' : undefined" class="bottom-link" @click="navigate">
        <component :is="link.icon" class="bottom-icon" aria-hidden="true" />
        <span>{{ link.label }}</span>
      </a>
    </RouterLink>
  </nav>
</template>

<style scoped>
.wt-nav { background: var(--wt-surface); border-bottom: 1px solid var(--wt-surface-border); }
.wordmark { display: inline-flex; align-items: center; min-height: 44px; flex: none; color: var(--wt-text); font-size: 1.15rem; font-weight: 700; letter-spacing: -.055em; }
.top-links { display: none; align-items: center; height: 100%; gap: .25rem; min-width: 0; }
.nav-link {
  display: inline-flex;
  align-items: center;
  height: 100%;
  padding-inline: .65rem;
  border-block: 2px solid transparent;
  color: var(--wt-control-text);
  font-size: .875rem;
  font-weight: 500;
  white-space: nowrap;
}
.nav-link:hover { color: var(--wt-text); background: var(--wt-hover); }
.nav-link[aria-current="page"] { color: var(--wt-text); border-bottom-color: var(--wt-accent); }
.theme-toggle { color: var(--wt-text-muted); }
.theme-toggle:hover { color: var(--wt-text); background: var(--wt-hover); }
.wt-bottom-nav {
  position: fixed;
  inset-inline: 0;
  bottom: 0;
  z-index: 30;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: var(--wt-surface);
  border-top: 1px solid var(--wt-surface-border);
}
.bottom-link {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: .2rem;
  min-width: 0;
  min-height: 56px;
  border-top: 2px solid transparent;
  color: var(--wt-control-text);
  font-size: .6875rem;
  font-weight: 600;
  line-height: 1;
}
.bottom-link span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bottom-icon { width: 1.25rem; height: 1.25rem; }
.bottom-link:hover { color: var(--wt-text); background: var(--wt-hover); }
.bottom-link[aria-current="page"] { color: var(--wt-accent); border-top-color: var(--wt-accent); background: var(--wt-selected); }
.bottom-link:focus-visible { outline-offset: -2px; }
@media (min-width: 768px) {
  .top-links { display: flex; }
  .wt-bottom-nav { display: none; }
}
</style>
