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
  { label: 'Home', path: '/', tabs: [] },
  {
    label: 'Budget',
    path: '/budget',
    keepsMonth: true,
    tabs: [
      { label: 'Plan', path: '/budget' },
      { label: 'Calendar', path: '/calendar' },
      { label: 'Review', path: '/review' },
    ],
  },
  {
    label: 'Balances',
    path: '/monthly-update',
    tabs: [
      { label: 'Update', path: '/monthly-update' },
      { label: 'History', path: '/data-points' },
    ],
  },
  {
    label: 'Analytics',
    path: '/analytics',
    tabs: [
      { label: 'Wealth', path: '/analytics' },
      { label: 'Income', path: '/income' },
      { label: 'Projections', path: '/projections' },
    ],
  },
  { label: 'Admin', path: '/admin', tabs: [] },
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
