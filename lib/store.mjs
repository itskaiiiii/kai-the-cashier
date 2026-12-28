import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomUUID } from 'node:crypto'
import { categories, currencies, types, toMinor, validDate } from '../public/ledger.js'

export class UserError extends Error {
  constructor(message, code = 400) {
    super(message)
    this.code = code
  }
}

function clean(value, limit) {
  return String(value ?? '')
    .trim()
    .replace(/[\u0000-\u001f]/g, ' ')
    .slice(0, limit)
}

function normalize(input) {
  const { currency, category, type, date, status } = input
  const merchant = clean(input.merchant, 120)
  const cardLast4 = clean(input.cardLast4, 10)
  if (!merchant) throw new UserError('请填写商户或交易名称')
  if (!currencies.includes(currency)) throw new UserError('请检查币种')
  if (
    !Object.hasOwn(categories, category) ||
    !Object.hasOwn(types, type) ||
    !['posted', 'pending'].includes(status)
  )
    throw new UserError('请检查分类、类型或支付状态')
  if (!validDate(date)) throw new UserError('请检查日期')
  if (cardLast4 && !/^\d{4}$/.test(cardLast4)) throw new UserError('只需填写卡号后四位，也可以留空')
  let minor
  try {
    minor = toMinor(input.amount, currency)
  } catch (error) {
    throw new UserError(error.message)
  }
  return { merchant, minor, currency, date, category, type, status, cardLast4, note: clean(input.note, 500) }
}

export class Ledger {
  constructor(filename) {
    this.db = new DatabaseSync(filename)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=3000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS entries (
        id TEXT PRIMARY KEY, payload TEXT NOT NULL, fingerprint TEXT UNIQUE, mime TEXT, image BLOB
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    this.db.prepare("INSERT OR IGNORE INTO settings VALUES ('token',?)").run(randomBytes(32).toString('hex'))
  }
  get token() {
    return this.db.prepare("SELECT value FROM settings WHERE key='token'").get().value
  }
  activateRelease(commit) {
    if (!commit) return null
    const row = this.db.prepare("SELECT value FROM settings WHERE key='release'").get()
    const previous = row && JSON.parse(row.value)
    if (previous?.commit === commit) return previous.updatedAt
    const updatedAt = new Date().toISOString()
    this.db
      .prepare("INSERT OR REPLACE INTO settings VALUES ('release',?)")
      .run(JSON.stringify({ commit, updatedAt }))
    return updatedAt
  }
  get preferences() {
    const saved = this.db.prepare("SELECT value FROM settings WHERE key='preferences'").get()
    return saved ? JSON.parse(saved.value) : { currency: 'USD', rates: {} }
  }
  set preferences({ currency, rates }) {
    if (!currencies.includes(currency) || !rates || typeof rates !== 'object' || Array.isArray(rates))
      throw new UserError('请检查本位币和参考汇率')
    const checked = {}
    for (const [code, rate] of Object.entries(rates)) {
      if (
        !currencies.includes(code) ||
        currency === code ||
        !/^\d{1,8}(?:\.\d{1,10})?$/.test(String(rate)) ||
        Number(rate) <= 0
      )
        throw new UserError('参考汇率必须为正数，最多保留 10 位小数')
      checked[code] = String(rate)
    }
    this.db
      .prepare("INSERT OR REPLACE INTO settings VALUES ('preferences',?)")
      .run(JSON.stringify({ currency, rates: checked }))
  }
  list() {
    return this.db
      .prepare('SELECT payload FROM entries ORDER BY rowid DESC')
      .all()
      .map((row) => JSON.parse(row.payload))
      .sort((a, b) => b.date.localeCompare(a.date))
  }
  find(fingerprint) {
    const row = this.db.prepare('SELECT payload FROM entries WHERE fingerprint=?').get(fingerprint)
    return row && JSON.parse(row.payload)
  }
  insert(input, { fingerprint = null, image, method = 'manual' } = {}) {
    const values = normalize(input)
    const similar =
      method !== 'manual' &&
      this.db
        .prepare(
          `
      SELECT 1 FROM entries WHERE json_extract(payload,'$.date')=? AND json_extract(payload,'$.currency')=?
      AND json_extract(payload,'$.minor')=? AND json_extract(payload,'$.type')=?
      AND lower(json_extract(payload,'$.merchant'))=lower(?) LIMIT 1
    `
        )
        .get(values.date, values.currency, values.minor, values.type, values.merchant)
    const needsReview = !!(input.needsReview || input.dateNeedsReview || similar)
    // Keep the fingerprint for retries even when the receipt never enters SQLite.
    const receipt = needsReview ? image : null
    const item = {
      id: randomUUID(),
      ...values,
      method,
      createdAt: new Date().toISOString(),
      hasImage: !!receipt,
      needsReview,
      dateNeedsReview: !!input.dateNeedsReview,
      similar: !!similar,
    }
    this.db
      .prepare('INSERT INTO entries VALUES (?,?,?,?,?)')
      .run(item.id, JSON.stringify(item), fingerprint, receipt?.mime ?? null, receipt?.bytes ?? null)
    return item
  }
  update(id, input) {
    const row = this.db.prepare('SELECT payload FROM entries WHERE id=?').get(id)
    if (!row) throw new UserError('找不到这笔账单', 404)
    const item = {
      ...JSON.parse(row.payload),
      ...normalize(input),
      hasImage: false,
      needsReview: false,
      dateNeedsReview: false,
      similar: false,
    }
    this.db
      .prepare('UPDATE entries SET payload=?, mime=NULL, image=NULL WHERE id=?')
      .run(JSON.stringify(item), id)
    return item
  }
  image(id) {
    return this.db.prepare('SELECT mime,image FROM entries WHERE id=?').get(id)
  }
  remove(id) {
    if (!this.db.prepare('DELETE FROM entries WHERE id=?').run(id).changes)
      throw new UserError('找不到这笔账单', 404)
  }
  close() {
    this.db.close()
  }
}
