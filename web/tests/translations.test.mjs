import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../src/i18n.ts'
import en from '../src/locales/en.json' with { type: 'json' }
import de from '../src/locales/de.json' with { type: 'json' }
import hr from '../src/locales/hr.json' with { type: 'json' }

test('translations preserve the English keys and placeholders', () => {
  const tokens = s => (s.match(/{\w+}/g) ?? []).sort().join()
  for (const messages of [de, hr]) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(en).sort())
    for (const key of Object.keys(en)) {
      const expected = tokens(en[key].split('|')[0])
      for (const form of messages[key].split('|')) assert.ok(form.trim() && tokens(form) === expected, key)
    }
  }
})

test('Croatian uses singular, few and other forms for counts', () => {
  const values = [0, 1, 2, 5, 12, 21, 24].map(count => i18n.global.t('keysCount', { count }, { locale: 'hr', plural: count }))
  assert.deepEqual(values, ['0 ključeva', '1 ključ', '2 ključa', '5 ključeva', '12 ključeva', '21 ključ', '24 ključa'])
})
