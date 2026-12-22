import { createI18n } from 'vue-i18n'
import en from './locales/en.json' with { type: 'json' }
import de from './locales/de.json' with { type: 'json' }
import hr from './locales/hr.json' with { type: 'json' }

export const languages = {
  en: { name: 'English', locale: 'en-US' },
  de: { name: 'Deutsch', locale: 'de-DE' },
  hr: { name: 'Hrvatski', locale: 'hr-HR' },
}
export type Language = keyof typeof languages
type Messages = typeof en
const messages: Record<Language, Messages> = { en, de, hr }
const preference = 'willow-language'

function getLanguage(): Language {
  try {
    if (typeof window === 'undefined') return 'en'
    const saved = window.localStorage.getItem(preference)
    if (saved && Object.prototype.hasOwnProperty.call(languages, saved)) return saved as Language
  } catch {
    return 'en'
  }
  return 'en'
}

export const language = getLanguage()
export const locale = languages[language].locale
const croatianPlurals = new Intl.PluralRules(languages.hr.locale)
export const i18n = createI18n({
  legacy: false, locale: language, fallbackLocale: 'en', messages,
  pluralRules: {
    hr(count, length) {
      const form = croatianPlurals.select(count)
      if (form === 'one') return 0
      return form === 'few' ? 1 : length - 1
    },
  },
})

export function tr(key: keyof Messages, values: Record<string, string | number> = {}) {
  return i18n.global.t(key, values)
}

const yearCount = new Intl.NumberFormat(locale, { style: 'unit', unit: 'year', unitDisplay: 'long' })
const monthCount = new Intl.NumberFormat(locale, { style: 'unit', unit: 'month', unitDisplay: 'long' })

export const formatYears = (count: number) => yearCount.format(count)
export const formatMonths = (count: number) => monthCount.format(count)

const errors = new Map((Object.keys(en) as Array<keyof Messages>)
  .filter(key => key.startsWith('error'))
  .map(key => [en[key], key]))

const errorMonth = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function translateApiError(message: string) {
  const months: Record<string, string> = {}
  const template = message.replace(/^Invalid state: (\w+: )?/, '').replace(/\b\d{4}-\d{2}\b(?!-)/g, month => {
    const name = 'month' + (Object.keys(months).length + 1)
    months[name] = errorMonth.format(new Date(month + '-01'))
    return `{${name}}`
  })
  const key = errors.get(template)
  return key ? tr(key, months) : message
}

export function setLanguage(next: Language) {
  if (next === language) return
  localStorage.setItem(preference, next)
  document.cookie = preference + '=' + next + '; Max-Age=31536000; Path=/; SameSite=Lax'
  window.location.reload()
}
