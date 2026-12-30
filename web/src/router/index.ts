import { defineAsyncComponent, shallowRef, type Component } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { rememberMonth } from '../composables/chosenMonth'
import { behind, followPages } from './pages'
import { pageTitle } from './sections'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (to, from, saved) => saved ?? ((to.path !== from.path || to.query.card !== from.query.card) && !behind.value ? { top: 0 } : false),
  routes: [
    { path: '/',              component: () => import('../pages/HomePage.vue') },
    { path: '/budget',       component: () => import('../pages/BudgetPage.vue') },
    { path: '/costs',        component: () => import('../pages/CostPage.vue') },
    { path: '/pocket',       component: () => import('../pages/PocketPage.vue') },
    { path: '/pockets',      component: () => import('../pages/AdminPage.vue') },
    { path: '/ledger',       component: () => import('../pages/AdminPage.vue') },
    { path: '/calendar',     component: () => import('../pages/PaymentCalendarPage.vue') },
    { path: '/review',       redirect: '/budget' },
    { path: '/analytics',    component: () => import('../pages/WealthOverviewPage.vue') },
    { path: '/projections',  component: () => import('../pages/ProjectionsPage.vue') },
    { path: '/insights',     component: () => import('../pages/InsightsPage.vue') },
    { path: '/income',       redirect: '/insights' },
    { path: '/data-points',  component: () => import('../pages/DataPointsPage.vue'), beforeEnter: ({ query }) => !!query.asset || { path: '/analytics', query } },
    { path: '/monthly-update', component: () => import('../pages/MonthlyUpdatePage.vue') },
    { path: '/admin',        component: () => import('../pages/AdminPage.vue') },
    { path: '/:rest(.*)*',   redirect: '/' },
  ],
})

followPages(router)
rememberMonth(new URLSearchParams(window.location.search).get('month'))

const preloadErrors = new WeakSet<Error>()
window.addEventListener('vite:preloadError', event => preloadErrors.add(event.payload))
export const failedPage = shallowRef<string>()

async function recoverLoad(error: Error, href: string) {
  if (!preloadErrors.has(error)) {
    console.error(error)
    return
  }
  failedPage.value = href
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
  if (!router.currentRoute.value.matched.length || !navigator.onLine || !entry) return
  const response = await fetch(entry.src, { method: 'HEAD', cache: 'no-store' }).catch(() => null)
  if (failedPage.value !== href || !response) return
  if (response.status === 404 || response.headers.get('content-type')?.startsWith('text/html')) {
    window.location.assign(href)
  }
}
router.onError((error, to) => recoverLoad(error, router.resolve(to).href))

export function lazyPart<T extends Component>(load: () => Promise<{ default: T }>, failed?: () => void) {
  return defineAsyncComponent(async () => {
    failedPage.value = undefined
    try {
      return (await load()).default
    } catch (error) {
      failed?.()
      void recoverLoad(error as Error, router.currentRoute.value.fullPath)
      throw error
    }
  })
}

router.afterEach((to, _from, failure) => {
  if (failure) return
  failedPage.value = undefined
  rememberMonth(to.query.month)
  document.title = pageTitle(to.path)
})

export default router
