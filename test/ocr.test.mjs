import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { ocr, readingOrder } from '../lib/ocr.mjs'

test('OCR joins price and label columns, allowing small vertical offsets', () => {
  const rows = readingOrder([
    { text: '$12.34', x: 0.8, y: 0.235, h: 0.05 },
    { text: '小计', x: 0.2, y: 0.42, h: 0.06 },
    { text: 'Total', x: 0.1, y: 0.22, h: 0.05 },
    { text: '$10.00', x: 0.8, y: 0.41, h: 0.05 },
    { text: 'Kai Coffee', x: 0.4, y: 0.8, h: 0.08 },
  ])
  assert.equal(rows, 'Kai Coffee\n小计 $10.00\nTotal $12.34')
  assert.equal(readingOrder([]), '')
})

test('OCR rejects empty input and reports when macOS is required', async () => {
  const message = process.platform === 'darwin' ? /有效的账单图片/ : /macOS/
  await assert.rejects(ocr({ mime: 'image/png', bytes: Buffer.alloc(0) }), message)
})

// Requires the native Vision service, unavailable in some development sandboxes.
test(
  'macOS Vision reads a synthetic bilingual receipt and rejects corrupt images',
  {
    skip: process.platform !== 'darwin' || process.env.KAI_TEST_OCR !== '1',
  },
  async () => {
    const bytes = await readFile(new URL('./fixtures/ocr.png', import.meta.url))
    const result = await ocr({ mime: 'image/png', bytes })
    assert.match(result, /Kai Coffee\n2026-12-27\n小计\s+\$10\.00\nTotal\s+\$12\.34/i)
    await assert.rejects(ocr({ mime: 'image/png', bytes: Buffer.from('bad') }), /无法读取图片/)
  }
)
