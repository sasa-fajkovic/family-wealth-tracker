import assert from 'node:assert/strict'
import test from 'node:test'
import { amountCents, pastedAmount, plainAmount } from '../src/utils/typedAmount.ts'

test('thousands separators go away only when both separators are clear', () => {
  for (const [text, plain] of [
    ['1.234,', '1234,'], ['1.234.567,89', '1234567,89'], ['-1.234,5', '-1234,5'], ['1,234.56', '1234.56'], ['1,234,567.8', '1234567.8'],
    ['1.234', '1.234'], ['1,234', '1,234'], ['1.23,4', '1.23,4'], ['12.34.567,8', '12.34.567,8'], ['20+15', '20+15'], ['', ''],
  ]) assert.equal(plainAmount(text), plain)
})

test('pasted amounts lose the euro sign, spaces and thousands separators', () => {
  for (const [text, plain] of [
    ['1.234,56 €', '1234,56'], ['€1,234.56', '1234.56'], [' 12,50 EUR\n', '12,50'], ['1\u00a0234\u202f567,89\u00a0€', '1234567,89'], ['− 45,00 €', '−45,00'],
    ['1.234.567', '1234567'], ['1,234,567', '1234567'], ['1.234', '1.234'], ['1,234', '1,234'], ['20 15', '20 15'], ['850', '850'],
  ]) assert.equal(pastedAmount(text), plain)
})

test('an amount is read in cents and anything unclear is not an amount', () => {
  for (const [text, cents] of [['1.200,5', 120050], ['2.000', 200000], ['-150', -15000], ['−150,07', -15007], ['12,', 1200], ['0', 0]]) assert.equal(amountCents(text), cents, text)
  for (const text of ['', '-', '900-5,10', '55+10', '900-', '12,345', '1,234,567', '1.20.30', '99999999999999999']) assert.ok(Number.isNaN(amountCents(text)), text)
})
