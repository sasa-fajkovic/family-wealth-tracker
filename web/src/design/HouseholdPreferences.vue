<script setup lang="ts">
import { Moon, Palette, Sun } from '@lucide/vue'
import { useTheme } from '../composables/useTheme'

const { theme } = useTheme()
</script>

<template>
  <div class="house-preferences">
    <section class="wt-card">
      <header>
        <h2><Palette aria-hidden="true" />Appearance</h2>
        <div class="theme-switch" role="group" aria-label="Color scheme">
          <button type="button" :aria-pressed="theme === 'light'" @click="theme = 'light'"><Sun />Light</button>
          <button type="button" :aria-pressed="theme === 'dark'" @click="theme = 'dark'"><Moon />Dark</button>
        </div>
      </header>
    </section>
    <section class="wt-card"><slot /></section>
  </div>
</template>

<style scoped>
.house-preferences { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: var(--panel-gap); margin-top: var(--panel-gap); }
section :deep(.backup-tools) { flex: 1; }
section { padding: var(--panel-pad); display: flex; flex-direction: column; justify-content: flex-start; gap: .85rem; }
header, h2, .theme-switch, button { display: flex; gap: .6rem; align-items: center; }
header { justify-content: space-between; flex-wrap: wrap; }
h2 svg { color: var(--wt-accent); }
.theme-switch { padding: .2rem; background: var(--wt-bg); border-radius: var(--wt-radius); gap: .1rem; }
.theme-switch button { font-size: .79rem; font-weight: 600; gap: .33rem; padding: .5rem .76rem; border-radius: calc(var(--wt-radius) - 2px); color: var(--wt-text-muted); }
.theme-switch button:hover { color: var(--wt-text); }
.theme-switch button[aria-pressed=true] { color: var(--wt-accent); background: var(--wt-surface); box-shadow: var(--shadow); }
@media (max-width: 949px) {
  .house-preferences { grid-template-columns: minmax(0,1fr); }
}
</style>
