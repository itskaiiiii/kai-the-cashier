import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createApp } from '../server.mjs'

async function client(t, options = {}) {
  const server = createApp({ database: ':memory:', ...options })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'

  return async function request(
    path,
    { method = 'GET', json, body, headers, status = 200, browser = true } = {}
  ) {
    const response = await fetch(base + path, {
      method,
      body: json === undefined ? body : JSON.stringify(json),
      headers: {
        ...(browser && { 'X-Kai': '1' }),
        ...(json !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
    })
    assert.equal(response.status, status, method + ' ' + path)
    const data = response.headers.get('content-type').startsWith('image/')
      ? Buffer.from(await response.arrayBuffer())
      : await response.json()
    if (status >= 400) assert.ok(data.message)
    return { data, headers: response.headers }
  }
}

const receipt = await readFile(new URL('./fixtures/ocr.png', import.meta.url))
const entry = {
  merchant: 'Kai Coffee',
  category: 'dining',
  amount: '12.34',
  currency: 'USD',
  date: '2026-12-27',
  type: 'expense',
  status: 'posted',
}

test('login gates the ledger, shortcut bearer permits capture only, logout invalidates the cookie', async (t) => {
  assert.throws(() => createApp({ host: '0.0.0.0' }), /KAI_PASSWORD/)
  assert.throws(() => createApp({ host: '0.0.0.0', password: '            ' }), /KAI_PASSWORD/)
  const password = 'example-password'
  const request = await client(t, { password })
  await request('ledger', { status: 401 })
  await request('token', { method: 'POST', status: 401 })
  await request('login', { method: 'POST', json: { password: 'wrong' }, status: 401 })
  const login = await request('login', { method: 'POST', json: { password } })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const {
    data: { token },
  } = await request('token', { method: 'POST', headers: { cookie } })
  const headers = { authorization: 'Bearer ' + token }
  const shortcut = { method: 'POST', browser: false, body: 'Kai Coffee\nTotal $12.34' }
  await request('capture', { ...shortcut, headers: { authorization: 'Bearer invalid' }, status: 401 })
  await request('capture', { ...shortcut, headers })
  await request('ledger', { headers, status: 401 })
  const { data } = await request('ledger', { headers: { cookie } })
  assert.equal(data.items.length, 1)
  assert.equal(data.items[0].minor, 1234)
  assert.equal(data.items[0].cardLast4, '')
  await request('logout', { method: 'POST', headers: { cookie } })
  await request('ledger', { headers: { cookie }, status: 401 })
})

test('passwordless API blocks cross-origin reads and unmarked writes', async (t) => {
  const request = await client(t)
  await request('ledger', { headers: { origin: 'https://example.org' }, status: 403 })
  await request('capture', { method: 'POST', browser: false, body: 'Lunch $2', status: 403 })
  assert.deepEqual((await request('ledger')).data.items, [])
})

test('shortcut shows the saved date and note, then uses the corrected entry on retry', async (t) => {
  const extract = t.mock.fn(async () => ({
    ...entry,
    date: '2026-08-04',
    dateNeedsReview: true,
    note: '已含小费',
    method: 'ai',
  }))
  const request = await client(t, { apiKey: 'test-only', extract })
  const {
    data: { token },
  } = await request('token', { method: 'POST' })
  const upload = {
    method: 'POST',
    browser: false,
    headers: { authorization: 'Bearer ' + token },
    json: { source: 'shortcut', text: 'Kai Coffee\nTotal $12.34' },
  }
  const { data } = await request('capture', upload)
  assert.equal(
    data.message,
    '已入账 · 2026-08-04（日期待核对） · Kai Coffee · 支出 USD 12.34 · 餐饮 · 备注 已含小费'
  )
  const [saved] = (await request('ledger')).data.items
  assert.equal(saved.id, data.transaction.id)
  assert.equal(saved.status, 'posted')
  assert.equal(saved.needsReview, true)
  assert.equal(saved.dateNeedsReview, true)

  const note = '🍵'.repeat(60)
  await request('entries/' + saved.id, { method: 'PUT', json: { ...entry, note } })
  const { data: retry } = await request('capture', upload)
  assert.equal(retry.duplicate, true)
  assert.match(retry.message, /未重复入账 · 2026-12-27 · /)
  assert.doesNotMatch(retry.message, /核对|已含小费/)
  assert.ok(retry.message.endsWith('备注 ' + '🍵'.repeat(48) + '…'))
  assert.equal(extract.mock.callCount(), 1)
  const { items } = (await request('ledger')).data
  assert.equal(items.length, 1)
  assert.equal(items[0].createdAt, saved.createdAt)
  assert.equal(items[0].note, note)
  assert.equal(items[0].needsReview, false)
  assert.equal(items[0].dateNeedsReview, false)
})

test('captures without review keep only the fingerprint for both posted and pending payments', async (t) => {
  for (const status of ['posted', 'pending']) {
    const extract = t.mock.fn(async () => ({ ...entry, status, method: 'ai', needsReview: false }))
    const request = await client(t, { apiKey: 'test-only', extract })
    const upload = { method: 'POST', body: receipt }
    const { data } = await request('capture', upload)
    const [saved] = (await request('ledger')).data.items
    assert.equal(saved.status, status)
    assert.equal(saved.needsReview, false)
    assert.equal(saved.hasImage, false)
    await request('entries/' + saved.id + '/image', { status: 404 })
    const { data: retry } = await request('capture', upload)
    assert.equal(retry.duplicate, true)
    assert.equal(retry.transaction.id, data.transaction.id)
    assert.equal(extract.mock.callCount(), 1)
  }
})

test('concurrent raw and base64 uploads keep one undated receipt until correction and deduplicate retries', async (t) => {
  const readImage = t.mock.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    return 'Kai Coffee\n小计 $10.00\nTotal $12.34'
  })
  const request = await client(t, { readImage })
  const upload = { method: 'POST', body: receipt, headers: { 'Content-Type': 'image/png' } }
  const responses = await Promise.all([
    request('capture', upload),
    request('capture', {
      method: 'POST',
      json: { image: 'data:image/png;base64,' + receipt.toString('base64') },
    }),
  ])
  assert.equal(readImage.mock.callCount(), 1)
  assert.deepEqual(responses.map((r) => r.data.duplicate).sort(), [false, true])
  const id = responses[0].data.transaction.id
  assert.equal(responses[1].data.url, '/?edit=' + id)
  const path = 'entries/' + id
  const [saved] = (await request('ledger')).data.items
  assert.equal(saved.dateNeedsReview, true)
  assert.equal(saved.hasImage, true)
  const image = await request(path + '/image')
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.deepEqual(image.data, receipt)

  await request(path, { method: 'PUT', json: { ...entry, amount: '14.25', cardLast4: '0089' } })
  await request(path + '/image', { status: 404 })
  const { data: retry } = await request('capture', upload)
  assert.equal(retry.duplicate, true)
  assert.match(retry.message, /14\.25.*0089/)
  assert.equal(readImage.mock.callCount(), 1)
  await request(path + '/image', { status: 404 })
  const {
    data: { items },
  } = await request('ledger')
  assert.equal(items.length, 1)
  assert.equal(items[0].minor, 1425)
  assert.equal(items[0].hasImage, false)
  assert.equal(items[0].needsReview, false)
  await request(path, { method: 'DELETE' })
  assert.deepEqual((await request('ledger')).data.items, [])
  assert.equal((await request('capture', upload)).data.duplicate, false)
})

test('a flagged receipt survives invalid edits and is removed when confirmed without changes', async (t) => {
  const extract = async () => ({ ...entry, method: 'ai', needsReview: true })
  const request = await client(t, { apiKey: 'test-only', extract })
  const { data } = await request('capture', { method: 'POST', body: receipt })
  const path = 'entries/' + data.transaction.id
  await request(path, { method: 'PUT', json: { ...entry, amount: '0' }, status: 400 })
  assert.deepEqual((await request(path + '/image')).data, receipt)
  const { data: saved } = await request(path, { method: 'PUT', json: entry })
  assert.equal(saved.needsReview, false)
  assert.equal(saved.hasImage, false)
  await request(path + '/image', { status: 404 })
})

test('AI retry after an error saves the image and flags a similar transaction for review', async (t) => {
  const extract = t.mock.fn(async () => ({ ...entry, method: 'ai' }))
  extract.mock.mockImplementationOnce(async () => {
    throw Error('识别失败')
  })
  const readImage = t.mock.fn()
  const request = await client(t, { apiKey: 'test-only', extract, readImage })
  const capture = { method: 'POST', json: { image: receipt.toString('base64') } }
  await request('entries', { method: 'POST', json: entry, status: 201 })
  await request('capture', { ...capture, status: 422 })
  const { data } = await request('capture', capture)
  assert.equal(readImage.mock.callCount(), 0)
  assert.equal(extract.mock.callCount(), 2)
  assert.deepEqual(extract.mock.calls[1].arguments[0].image.bytes, receipt)
  assert.equal(data.duplicate, false)
  assert.match(data.message, /可能重复/)
  const {
    data: { items },
  } = await request('ledger')
  assert.equal(items.length, 2)
  assert.equal(items[0].method, 'ai')
  assert.equal(items[0].similar, true)
  assert.equal(items[0].needsReview, true)
  assert.equal(items[0].hasImage, true)
  const path = 'entries/' + items[0].id
  assert.deepEqual((await request(path + '/image')).data, receipt)
  await request(path, { method: 'DELETE' })
  await request(path + '/image', { status: 404 })
})

test('manual entries from older clients discard attached images', async (t) => {
  const request = await client(t)
  const json = { ...entry, image: receipt.toString('base64') }
  const { data } = await request('entries', { method: 'POST', json, status: 201 })
  assert.equal(data.hasImage, false)
  await request('entries/' + data.id + '/image', { status: 404 })
})

test('currency preferences persist and guide local capture without overriding explicit currencies', async (t) => {
  const request = await client(t)
  const prefs = { currency: 'CNY', rates: { JPY: '0.045', USD: '7.12' } }
  await request('settings', { method: 'PUT', json: prefs })
  await request('settings', { method: 'PUT', json: { ...prefs, rates: { USD: '0' } }, status: 400 })
  const snack = { method: 'POST', json: { text: '咖啡店\n实付 23.90' } }
  await request('capture', snack)
  assert.equal((await request('capture', snack)).data.duplicate, true)
  const { data: hotel } = await request('capture', {
    method: 'POST',
    body: 'Kai Hotel\nBooking confirmation\nTotal JPY 10,000\nPay at hotel',
  })
  assert.match(hotel.message, /待支付/)
  const { data } = await request('ledger')
  assert.ok(hotel.message.includes(data.today + '（日期待核对）'))
  assert.doesNotMatch(hotel.message, /备注/)
  assert.ok(data.items.every((item) => item.dateNeedsReview && item.needsReview))
  assert.deepEqual(data.preferences, prefs)
  assert.deepEqual(
    data.items.map((row) => [row.currency, row.minor, row.status]),
    [
      ['JPY', 10000, 'pending'],
      ['CNY', 2390, 'posted'],
    ]
  )
})

test('invalid inputs and failed recognition leave the ledger unchanged', async (t) => {
  const request = await client(t)
  await request('capture', { method: 'POST', body: ' ', status: 400 })
  await request('capture', { method: 'POST', body: 'Kai Coffee', status: 422 })
  await request('capture', { method: 'POST', json: { image: 'broken' }, status: 415 })
  for (const invalid of [
    { date: '2026-02-29' },
    { amount: '0' },
    { amount: '12.001' },
    { cardLast4: '12345' },
  ]) {
    await request('entries', { method: 'POST', json: { ...entry, ...invalid }, status: 400 })
  }
  assert.deepEqual((await request('ledger')).data.items, [])
  const { data } = await request('entries', { method: 'POST', json: entry, status: 201 })
  assert.equal(data.method, 'manual')
  assert.equal(data.minor, 1234)
})
