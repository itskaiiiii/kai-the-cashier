export const categories = {
  dining: '餐饮',
  groceries: '超市',
  shopping: '购物',
  transport: '交通',
  travel: '旅行',
  home: '居家',
  health: '健康',
  entertainment: '娱乐',
  other: '其他',
}
export const types = { expense: '支出', income: '收入', refund: '退款' }
export const currencies = [
  ...new Set([
    'USD',
    'CNY',
    'EUR',
    'JPY',
    'HKD',
    'CAD',
    'GBP',
    'AUD',
    'TWD',
    'KRW',
    'SGD',
    'THB',
    ...Intl.supportedValuesOf('currency'),
  ]),
]
const precision = new Map()
export function decimals(currency) {
  if (!precision.has(currency))
    precision.set(
      currency,
      Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
    )
  return precision.get(currency)
}

export function dateKey(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

export function validDate(date) {
  return (
    typeof date === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    date >= '1900-01-01' &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  )
}

export function recentEntries(items) {
  // createdAt is UTC ISO text. Keep the original ledger order for ties and preview rows.
  return [...items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 6)
}

export function displayAmount(minor, currency, symbol = true) {
  const digits = decimals(currency)
  return (minor / 10 ** digits).toLocaleString('en-US', {
    style: symbol ? 'currency' : 'decimal',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function toMinor(amount, currency) {
  const value = String(amount).trim()
  const scale = decimals(currency)
  if (!/^\d{1,10}(?:\.\d+)?$/.test(value) || Number(value) <= 0) throw Error('请输入大于零的有效金额')
  const [whole, fraction = ''] = value.split('.')
  if (/[1-9]/.test(fraction.slice(scale))) throw Error(currency + ' 金额最多保留 ' + scale + ' 位小数')
  return Number(whole + fraction.slice(0, scale).padEnd(scale, '0'))
}

// Rates are units of the base currency per unit of each original currency.
// Round once per entry to the smallest unit before adding or subtracting.
export function totalIn(item, base, rates) {
  if (item.currency === base) return item.minor
  if (!rates[item.currency]) return null
  const scale = 10n ** BigInt(decimals(item.currency))
  const [integer, fraction = ''] = String(rates[item.currency]).split('.')
  const denominator = scale * 10n ** BigInt(fraction.length)
  const value = BigInt(item.minor) * BigInt(integer + fraction) * 10n ** BigInt(decimals(base))
  const rounded = Number((value + denominator / 2n) / denominator)
  return Number.isSafeInteger(rounded) ? rounded : null
}

export function report(items, base, rates = {}) {
  const byCategory = {},
    days = {},
    missing = new Set()
  let income = 0,
    expenses = 0,
    refunds = 0,
    count = 0
  for (const item of items) {
    if (item.status !== 'posted') continue
    const amount = totalIn(item, base, rates)
    if (amount === null) {
      missing.add(item.currency)
      continue
    }
    count++
    if (!amount) continue
    if (item.type === 'income') {
      income += amount
      continue
    }
    if (item.type === 'refund') {
      refunds += amount
      continue
    }
    expenses += amount
    byCategory[item.category] = (byCategory[item.category] || 0) + amount
    days[item.date.slice(-2)] = (days[item.date.slice(-2)] || 0) + amount
  }
  return { expenses, income, refunds, count, days, byCategory, missing: [...missing] }
}
