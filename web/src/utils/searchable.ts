import { tr } from '../i18n.ts'
import { hasKeyboard } from './keyboard.ts'

const long = 8

export function searchable(options: unknown[]) {
  return { filter: options.length > long, autoFilterFocus: hasKeyboard(), filterPlaceholder: tr('search'), emptyFilterMessage: tr('noMatches') }
}
