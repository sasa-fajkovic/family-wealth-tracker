import { computed, ref, watch } from 'vue'

type Theme = 'dark' | 'light'

const STORAGE_KEY = 'wealthtrack-theme'

function getInitial(): Theme {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return 'light'
}

function applyTheme(theme: Theme) {
  if (theme === 'dark') {
    document.documentElement.classList.add('p-dark')
    document.documentElement.style.colorScheme = 'dark'
  } else {
    document.documentElement.classList.remove('p-dark')
    document.documentElement.style.colorScheme = 'light'
  }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--wt-bg').trim())
}

const theme = ref<Theme>(getInitial())
applyTheme(theme.value)

watch(theme, (t) => {
  applyTheme(t)
  localStorage.setItem(STORAGE_KEY, t)
})

const personColors = computed(() => {
  if (theme.value === 'light') return undefined
  const css = getComputedStyle(document.documentElement)
  return ['in', 'fund', 'out', 'gold', 'pink', 'rest', 'blue', 'main'].map(tone =>
    css.getPropertyValue('--chart-' + tone).trim())
})

export function useTheme() {
  function toggle() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }
  return { theme, toggle, personColors }
}
