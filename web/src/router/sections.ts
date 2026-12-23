import { tr } from '../i18n'

export interface SectionTab {
  label: string
  path: string
  anyMonth?: boolean
}

export interface Section {
  label: string
  path: string
  tabs: SectionTab[]
  inside?: string[]
}

export const sections: Section[] = [
  { label: tr('home'), path: '/', tabs: [] },
  {
    label: tr('budget'),
    path: '/budget',
    tabs: [
      { label: tr('plan'), path: '/budget' },
      { label: tr('pockets'), path: '/pockets' },
      { label: tr('ledger'), path: '/ledger' },
      { label: tr('calendar'), path: '/calendar' },
      { label: tr('income'), path: '/income', anyMonth: true },
    ],
    inside: ['/costs'],
  },
  {
    label: tr('wealth'),
    path: '/analytics',
    tabs: [
      { label: tr('overview'), path: '/analytics' },
      { label: tr('updateBalances'), path: '/monthly-update' },
      { label: tr('history'), path: '/data-points' },
      { label: tr('projections'), path: '/projections' },
    ],
  },
  { label: tr('household'), path: '/admin', tabs: [] },
]

export function sectionOf(path: string) {
  return sections.find(section => section.path === path || section.tabs.some(tab => tab.path === path) || section.inside?.includes(path))
}

export function pageTitle(path: string) {
  const section = sectionOf(path)
  if (!section) return 'WealthTrack'
  const tab = section.tabs.find(item => item.path === path)
  return `${section.label}${tab ? ` · ${tab.label}` : ''} — WealthTrack`
}
