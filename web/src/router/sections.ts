import { tr } from '../i18n'
import type { LocationQuery, RouteLocationRaw } from 'vue-router'
import { isMonth } from '../utils/budget'

export interface SectionTab {
  label: string
  path: string
}

export interface Section {
  label: string
  path: string
  tabs: SectionTab[]
  keepsMonth?: boolean
}

export const sections: Section[] = [
  { label: tr('home'), path: '/', tabs: [] },
  {
    label: tr('budget'),
    path: '/budget',
    keepsMonth: true,
    tabs: [
      { label: tr('plan'), path: '/budget' },
      { label: tr('calendar'), path: '/calendar' },
    ],
  },
  {
    label: tr('balances'),
    path: '/monthly-update',
    tabs: [
      { label: tr('updateLabel'), path: '/monthly-update' },
      { label: tr('history'), path: '/data-points' },
    ],
  },
  {
    label: tr('insights'),
    path: '/analytics',
    tabs: [
      { label: tr('wealth'), path: '/analytics' },
      { label: tr('income'), path: '/income' },
      { label: tr('projections'), path: '/projections' },
    ],
  },
  { label: tr('household'), path: '/admin', tabs: [] },
]

export function sectionOf(path: string) {
  return sections.find(section => section.path === path || section.tabs.some(tab => tab.path === path))
}

export function sectionTarget(section: Section, path: string, query: LocationQuery): RouteLocationRaw {
  return section.keepsMonth && isMonth(query.month) ? { path, query: { month: query.month } } : path
}

export function pageTitle(path: string) {
  const section = sectionOf(path)
  if (!section) return 'WealthTrack'
  const tab = section.tabs.find(item => item.path === path)
  return `${section.label}${tab ? ` · ${tab.label}` : ''} — WealthTrack`
}
