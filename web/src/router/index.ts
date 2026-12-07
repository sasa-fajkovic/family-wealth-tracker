import { createRouter, createWebHistory } from 'vue-router'
import { pageTitle } from './sections'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/',              component: () => import('../pages/DashboardPage.vue') },
    { path: '/budget',       component: () => import('../pages/BudgetPage.vue') },
    { path: '/calendar',     component: () => import('../pages/PaymentCalendarPage.vue') },
    { path: '/review',       component: () => import('../pages/ReviewPage.vue') },
    { path: '/analytics',    component: () => import('../pages/AnalyticsPage.vue') },
    { path: '/projections',  component: () => import('../pages/ProjectionsPage.vue') },
    { path: '/income',      component: () => import('../pages/CashInflowPage.vue') },
    { path: '/data-points',  component: () => import('../pages/DataPointsPage.vue') },
    { path: '/monthly-update', component: () => import('../pages/MonthlyUpdatePage.vue') },
    { path: '/admin',        component: () => import('../pages/AdminPage.vue') },
  ],
})

router.afterEach((to, _from, failure) => {
  if (!failure) document.title = pageTitle(to.path)
})

export default router
