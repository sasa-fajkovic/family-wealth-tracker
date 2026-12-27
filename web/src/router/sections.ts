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
      { label: tr('calendar'), path: '/calendar' },
      { label: tr('pockets'), path: '/pockets' },
      { label: tr('insights'), path: '/insights', anyMonth: true },
    ],
    inside: ['/costs', '/pocket'],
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
  { label: tr('household'), path: '/admin', tabs: [], inside: ['/ledger'] },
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
