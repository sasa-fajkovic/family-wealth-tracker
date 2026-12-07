import { createApp } from 'vue'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import Tooltip from 'primevue/tooltip'
import Aura from '@primeuix/themes/aura'
import 'primeicons/primeicons.css'
import './index.css'
import App from './App.vue'
import router from './router'
import { vActiveScroll } from './directives/activeScroll'
import './utils/crispCharts'

const app = createApp(App)
app.use(PrimeVue, {
  theme: {
    preset: Aura,
    options: {
      // Force dark mode always — :root is always present
      darkModeSelector: '.p-dark',
      cssLayer: { name: 'primevue', order: 'wt-base, primevue' },
    },
  },
})
app.use(ConfirmationService)
app.directive('tooltip', Tooltip)
app.directive('active-scroll', vActiveScroll)
app.use(router)
app.mount('#root')
