import { createApp } from 'vue'
import PrimeVue from 'primevue/config'
import PrimeVueStyles from '@primevue/core/base'
import Aura from '@primeuix/themes/aura'
import 'primeicons/primeicons.css'
import './index.css'
import './design/house.css'
import { i18n, language, tr } from './i18n'
import { installNumericFields } from './utils/numericFields'
import App from './App.vue'
import router from './router'
import { vReturnFocus } from './directives/returnFocus'
import { lockPageBehindPopups } from './utils/pageLock'
import { hideFocusRingAfterPress } from './utils/pressed'

if (matchMedia('(display-mode: standalone)').matches) document.querySelector<HTMLMetaElement>('meta[name=viewport]')!.content += ', viewport-fit=cover'
installNumericFields(document)
hideFocusRingAfterPress(document.documentElement)
PrimeVueStyles.clearLoadedStyleNames = () => {}
document.documentElement.lang = language
const app = createApp(App)
app.use(i18n)
app.use(PrimeVue, {
  locale: { aria: { close: tr('close') }, accept: tr('confirm'), reject: tr('cancel') },
  pt: { dialog: { transition: { css: false } } },
  theme: {
    preset: Aura,
    options: {
      darkModeSelector: '.p-dark',
      cssLayer: { name: 'primevue', order: 'wt-base, primevue' },
    },
  },
})
app.directive('return-focus', vReturnFocus)
app.use(router)
app.mount('#root')
lockPageBehindPopups(document.getElementById('root')!)
