import { createServer } from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Ledger, UserError } from './lib/store.mjs'
import { version, commit } from './lib/version.mjs'
import { ocr } from './lib/ocr.mjs'
import { recognize, DEFAULT_MODEL } from './lib/recognition.mjs'
import { dateKey, displayAmount, categories, types } from './public/ledger.js'

const localHosts = ['127.0.0.1', 'localhost', '::1']
const maxImage = 10 * 1024 * 1024
const assets = new Map([
  ['/', 'index.html'],
  ['/app.js', 'app.js'],
  ['/ledger.js', 'ledger.js'],
  ['/ui.js', 'ui.js'],
  ['/style.css', 'style.css'],
  ['/kai.svg', 'kai.svg'],
  ['/capture.svg', 'capture.svg'],
  ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/iphone', '../docs/iphone.md'],
])
const mimeTypes = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  svg: 'image/svg+xml',
  webmanifest: 'application/manifest+json',
  md: 'text/plain',
}

function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function read(req, limit) {
  const buffers = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new UserError('上传内容过大，图片上限为 10 MB', 413)
    buffers.push(chunk)
  }
  return Buffer.concat(buffers)
}

function parse(bytes) {
  try {
    const value = JSON.parse(bytes)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  throw new UserError('请提交有效的 JSON 对象')
}

function photo(bytes) {
  if (bytes.length > maxImage) throw new UserError('请将图片缩小到 10 MB 以内', 413)
  const prefix = bytes.subarray(0, 12).toString('hex')
  if (prefix.startsWith('ffd8ff')) return { mime: 'image/jpeg', bytes }
  if (prefix.startsWith('89504e470d0a1a0a')) return { mime: 'image/png', bytes }
  if (/^52494646.{8}57454250/.test(prefix)) return { mime: 'image/webp', bytes }
  throw new UserError('请上传 JPEG、PNG 或 WebP 图片', 415)
}

async function getCapture(req) {
  const type = req.headers['content-type']?.split(';')[0].trim()
  const bytes = await read(req, type === 'application/json' ? 15 * 1024 * 1024 : maxImage)
  let text = '',
    image
  if (type === 'application/json') {
    const data = parse(bytes)
    if (typeof data.text === 'string') text = data.text
    if (typeof data.image === 'string' && data.image)
      image = photo(Buffer.from(data.image.replace(/^data:image\/[^;]+;base64,/, ''), 'base64'))
  } else if (type === 'text/plain') text = bytes.toString('utf8')
  else image = photo(bytes)
  text = text.trim()
  if ((!image && !text) || text.length > 32000) throw new UserError('请提供一张图片或不超过 32,000 字的文字')
  return { text, image }
}

function matches(value, secret) {
  const bytes = Buffer.from(value || '')
  return bytes.length === Buffer.byteLength(secret) && timingSafeEqual(bytes, Buffer.from(secret))
}

function captureMessage(item, duplicate) {
  const status = duplicate ? '已记录，未重复入账' : item.status === 'pending' ? '已记录待支付' : '已入账'
  const note = Array.from(item.note || '')
  return [
    status,
    item.date + (item.dateNeedsReview ? '（日期待核对）' : ''),
    item.merchant,
    types[item.type] + ' ' + item.currency + ' ' + displayAmount(item.minor, item.currency, false),
    categories[item.category],
    item.cardLast4 && '•••• ' + item.cardLast4,
    item.similar ? '可能重复，请核对' : item.needsReview && !item.dateNeedsReview && '请核对',
    note.length > 0 && '备注 ' + (note.length > 48 ? note.slice(0, 48).join('') + '…' : item.note),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function createApp({
  database = ':memory:',
  password = '',
  host = '127.0.0.1',
  apiKey = '',
  model = DEFAULT_MODEL,
  extract = recognize,
  readImage = ocr,
} = {}) {
  if ((!localHosts.includes(host) || password) && password.trim().length < 12)
    throw Error('开启网络访问或登录时，必须在 .env 中设置至少 12 位的 KAI_PASSWORD。')
  const ledger = new Ledger(database)
  const release = { version, commit, updatedAt: ledger.activateRelease(commit) }
  const sessions = new Map()
  const attempts = new Map()
  const active = new Map()

  async function capture(req, res) {
    const { image, text } = await getCapture(req)
    const today = dateKey()
    // Identical images remain idempotent. The same short text can recur on another day.
    const fingerprint = createHash('sha256')
      .update(image ? image.bytes : today + '\0' + text)
      .digest('hex')
    let item = ledger.find(fingerprint)
    let duplicate = true
    if (!item && !active.has(fingerprint)) {
      if (active.size >= 4) throw new UserError('正在处理其他账单，请稍后再试', 429)
      duplicate = false
      const job = (async () => {
        let result
        try {
          const localText = image && !apiKey ? await readImage(image) : ''
          result = await extract({
            image,
            text: [text, localText].filter(Boolean).join('\n'),
            today,
            defaultCurrency: ledger.preferences.currency,
            apiKey,
            model,
          })
        } catch (error) {
          throw new UserError(error.message, 422)
        }
        return ledger.insert(result, { image, fingerprint, method: result.method })
      })()
      active.set(fingerprint, job)
      try {
        item = await job
      } finally {
        active.delete(fingerprint)
      }
    }
    item ??= await active.get(fingerprint)
    const message = captureMessage(item, duplicate)
    json(res, { message, duplicate, transaction: { id: item.id }, url: '/?edit=' + item.id })
  }

  async function route(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    const { method, headers } = req
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname
    // A passwordless instance never accepts external Host names or cross-site API calls.
    if (!password && !localHosts.includes(new URL('http://' + headers.host).hostname.replace(/^\[|\]$/g, '')))
      throw new UserError('此账本仅允许本机访问', 403)
    if (method === 'GET' && assets.has(path)) {
      const filename = assets.get(path)
      const content = readFileSync(new URL('./public/' + filename, import.meta.url))
      res.setHeader('Content-Type', mimeTypes[filename.split('.').pop()] + '; charset=utf-8')
      return res.end(content)
    }
    const isCapture = method === 'POST' && path === '/api/capture'
    if (isCapture && headers.authorization) {
      if (!matches(headers.authorization, 'Bearer ' + ledger.token))
        throw new UserError('快捷指令令牌无效', 401)
      return capture(req, res)
    }
    if (
      headers['sec-fetch-site'] === 'cross-site' ||
      (headers.origin && !['http://' + headers.host, 'https://' + headers.host].includes(headers.origin)) ||
      (method !== 'GET' && headers['x-kai'] !== '1')
    )
      throw new UserError('请从账本页面操作', 403)
    const sessionId = headers.cookie?.match(/(?:^|; *)kai=([a-f0-9]{64})(?:;|$)/)?.[1]
    if (path === '/api/login' && method === 'POST' && password) {
      const now = Date.now()
      for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id)
      for (const [ip, entry] of attempts) if (entry.until <= now) attempts.delete(ip)
      const ip = req.socket.remoteAddress
      const tries = attempts.get(ip) || { count: 0, until: now + 60000 }
      if (tries.count >= 8) throw new UserError('请稍后再试', 429)
      if (!matches(String(parse(await read(req, 4096)).password), password)) {
        tries.count++
        attempts.set(ip, tries)
        throw new UserError('密码不正确', 401)
      }
      attempts.delete(ip)
      const id = randomBytes(32).toString('hex')
      sessions.set(id, now + 30 * 86400000)
      const secure = headers['x-forwarded-proto'] === 'https' || headers.origin?.startsWith('https://')
      res.setHeader(
        'Set-Cookie',
        'kai=' + id + '; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : '')
      )
      return json(res, { ok: true })
    }
    if (password && !(sessions.get(sessionId) > Date.now())) throw new UserError('请先登录', 401)
    if (isCapture) return capture(req, res)
    if (method === 'GET' && path === '/api/ledger')
      return json(res, {
        items: ledger.list(),
        preferences: ledger.preferences,
        release,
        today: dateKey(),
        requiresLogin: !!password,
        recognition: apiKey ? model : process.platform === 'darwin' ? 'local' : 'text',
      })
    if (method === 'POST' && path === '/api/logout') {
      sessions.delete(sessionId)
      res.setHeader('Set-Cookie', 'kai=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict')
      return json(res, { ok: true })
    }
    if (method === 'POST' && path === '/api/token') return json(res, { token: ledger.token })
    if (method === 'PUT' && path === '/api/settings') {
      ledger.preferences = parse(await read(req, 32768))
      return json(res, ledger.preferences)
    }
    if (method === 'POST' && path === '/api/entries') {
      // Accept old clients' larger requests, but ignore photos on manual entries.
      const body = parse(await read(req, 15 * 1024 * 1024))
      return json(res, ledger.insert(body), 201)
    }
    const entry = path.match(/^\/api\/entries\/([a-f0-9-]+)(\/image)?$/)
    if (entry) {
      const [, id, suffix] = entry
      if (!suffix && method === 'PUT') return json(res, ledger.update(id, parse(await read(req, 16384))))
      if (!suffix && method === 'DELETE') {
        ledger.remove(id)
        return json(res, { ok: true })
      }
      if (suffix && method === 'GET') {
        const row = ledger.image(id)
        if (row?.image) {
          res.setHeader('Content-Type', row.mime)
          return res.end(row.image)
        }
      }
    }
    throw new UserError('找不到请求的内容', 404)
  }

  const server = createServer((req, res) =>
    route(req, res).catch((error) => {
      if (error instanceof UserError) return json(res, { message: error.message }, error.code)
      console.error('Request failed:', error.code || error.name)
      json(res, { message: '服务暂时不可用，请稍后再试' }, 500)
    })
  )
  server.on('close', () => ledger.close())
  return server
}

if (import.meta.main) {
  process.umask(0o077)
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 4317)
  const dir = resolve(process.env.KAI_DATA_DIR || 'data')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const server = createApp({
    host,
    password: process.env.KAI_PASSWORD,
    apiKey: process.env.OPENAI_API_KEY?.trim(),
    model: process.env.OPENAI_MODEL || DEFAULT_MODEL,
    database: resolve(dir, 'kai.sqlite'),
  })
  server.listen(port, host, () => console.log('Kai · http://' + host + ':' + port))
  // Drain active captures and let the close handler flush SQLite before exit.
  process.once('SIGTERM', () => server.close())
  process.once('SIGINT', () => server.close())
}
