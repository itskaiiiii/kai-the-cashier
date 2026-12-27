import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ledger } from '../lib/store.mjs'
import { toMinor, totalIn, report } from '../public/ledger.js'

const common = {
  merchant: 'Test',
  date: '2026-12-02',
  type: 'expense',
  category: 'dining',
  status: 'posted',
  currency: 'USD',
}

test('currency precision and half-up conversion are exact', () => {
  assert.equal(toMinor('32.09', 'USD'), 3209)
  assert.equal(toMinor('3210', 'JPY'), 3210)
  assert.equal(toMinor('7.005', 'KWD'), 7005)
  assert.throws(() => toMinor('46.5', 'JPY'))
  assert.throws(() => toMinor('1e4', 'USD'))
  assert.equal(totalIn({ currency: 'JPY', minor: 137 }, 'USD', { JPY: '0.005' }), 69)
  assert.equal(totalIn({ currency: 'CNY', minor: 3500 }, 'USD', { CNY: '0.143' }), 501)
  assert.equal(totalIn({ currency: 'KWD', minor: 11 }, 'JPY', {}), null)
})

test('reports separate refunds, income, pending items and missing rates', () => {
  const totals = report(
    [
      { ...common, minor: 420 },
      { ...common, minor: 450, currency: 'JPY' },
      { ...common, minor: 100, status: 'pending' },
      { ...common, minor: 1900, currency: 'CNY' },
      { ...common, minor: 190, type: 'refund' },
      { ...common, minor: 7500, type: 'income' },
    ],
    'USD',
    { CNY: '0.14' }
  )
  assert.deepEqual(totals, {
    expenses: 686,
    refunds: 190,
    income: 7500,
    count: 4,
    days: { '02': 686 },
    byCategory: { dining: 686 },
    missing: ['JPY'],
  })
})

test('restart reopens existing transactions, settings and capture key', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kai-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const name = join(dir, 'test.sqlite')
  const first = new Ledger(name)
  const token = first.token
  const entry = first.insert({ ...common, amount: '10.05' })
  first.preferences = { currency: 'USD', rates: { CNY: '0.14' } }
  first.close()
  const second = new Ledger(name)
  assert.deepEqual(second.list(), [entry])
  assert.equal(second.token, token)
  assert.equal(second.preferences.rates.CNY, '0.14')
  second.close()
})
