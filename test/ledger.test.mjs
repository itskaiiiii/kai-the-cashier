import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ledger } from '../lib/store.mjs'
import { toMinor, totalIn, recentEntries, report } from '../public/ledger.js'
import { row } from '../public/ui.js'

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

test('the six most recent submissions span months without reordering the monthly ledger', () => {
  const items = Array.from({ length: 7 }, (_, i) => ({
    ...common,
    id: i,
    date: i === 6 ? '2025-08-04' : '2026-12-02',
    createdAt: `2026-12-02T09:0${i}:00.000Z`,
  }))
  const recent = recentEntries(items)
  assert.deepEqual(
    recent.map((item) => item.id),
    [6, 5, 4, 3, 2, 1]
  )
  assert.equal(items[0].id, 0)
  assert.equal(recent[0].date, '2025-08-04')
  const preview = [{ id: 'sample0' }, { id: 'sample1' }]
  assert.deepEqual(recentEntries(preview), preview)
})

test('recent rows show the full transaction date and preserve concurrent review notices', () => {
  const item = {
    ...common,
    minor: 1234,
    status: 'pending',
    dateNeedsReview: true,
    similar: true,
    needsReview: true,
  }
  const markup = row(item, '2027-01-01', { fullDate: true })
  assert.match(markup, /2026-12-02/)
  assert.match(markup, /待支付/)
  assert.match(markup, /日期待核对/)
  assert.match(markup, /可能重复/)
  assert.match(row({ ...common, minor: 1234 }, common.date), /今天/)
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

test('SQLite retains only unreviewed photos across restarts and keeps fingerprints after confirmation', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kai-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const name = join(dir, 'test.sqlite')
  const image = { mime: 'image/png', bytes: new Uint8Array([1, 2, 3]) }
  const input = { ...common, amount: '4.50' }
  const first = new Ledger(name)
  const clean = first.insert(input, { image, method: 'local', fingerprint: 'clean' })
  const flagged = first.insert(
    { ...input, amount: '7.25', needsReview: true },
    { image, method: 'ai', fingerprint: 'flagged' }
  )
  first.close()

  const second = new Ledger(name)
  assert.deepEqual({ ...second.image(clean.id) }, { mime: null, image: null })
  assert.deepEqual({ ...second.image(flagged.id) }, { mime: image.mime, image: image.bytes })
  const confirmed = second.update(flagged.id, { ...input, amount: '7.25' })
  second.close()

  const third = new Ledger(name)
  assert.deepEqual({ ...third.image(flagged.id) }, { mime: null, image: null })
  assert.deepEqual(third.find('flagged'), confirmed)
  assert.deepEqual(third.find('clean'), clean)
  third.close()
})
