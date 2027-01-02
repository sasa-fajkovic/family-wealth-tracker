import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n, translateApiError } from '../src/i18n.ts'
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

test('what the server refuses about a pocket is said with its name, month and amount', () => {
  const said = [
    ['The pocket "Boat "A"" is open from 2027-03. Set "Open from" to 2027-01 or earlier first.', 'The pocket "Boat "A"" is open from March 2027. Set "Open from" to January 2027 or earlier first.'],
    ['Invalid state: budget: The pocket "Trips" was closed in 2027-03. Open it again first.', 'The pocket "Trips" was closed in March 2027. Open it again first.'],
    ['The pocket "Trips" has -1234.50 EUR at the end of 2027-03. It must be 0 to close. Move the money or keep the pocket open.', 'The pocket "Trips" has -€1,234.50 at the end of March 2027. It must be 0 to close. Move the money or keep the pocket open.'],
    ['The pocket "Bills" gets its amount from the app. Turn off "For recurring costs" first.', 'The pocket "Bills" gets its amount from the app. Turn off "For recurring costs" first.'],
    ['This pocket has money in 2027-03. Set "Open from" to that month or earlier.', 'This pocket has money in March 2027. Set "Open from" to that month or earlier.'],
    ['This pocket has an amount, a move or a cost in 2027-03. Close it in that month or later, or remove that entry first.', 'This pocket has an amount, a move or a cost in March 2027. Close it in that month or later, or remove that entry first.'],
  ]
  assert.deepEqual(said.map(([text]) => translateApiError(text)), said.map(([, shown]) => shown))
})
