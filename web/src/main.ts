import { createApp } from 'vue'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import Aura from '@primeuix/themes/aura'
import 'primeicons/primeicons.css'
import './index.css'
import './design/house.css'
import App from './App.vue'
import router from './router'
import { vActiveScroll } from './directives/activeScroll'
import './utils/crispCharts'
import './design/charts'

const app = createApp(App)
app.use(PrimeVue, {
  pt: { dialog: { transition: { css: false } } },
  theme: {
    preset: Aura,
    options: {
      // Force dark mode always — :root is always present
      darkModeSelector: '.p-dark',
      cssLayer: { name: 'primevue', order: 'wt-base, primevue' },
    },
  },
})
app.directive('tooltip', Tooltip)
app.directive('active-scroll', vActiveScroll)
app.use(router)
app.mount('#root')
