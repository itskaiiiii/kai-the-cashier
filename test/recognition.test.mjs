import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_MODEL, recognize } from '../lib/recognition.mjs'

const today = '2026-12-27'
const parse = (text, defaultCurrency) => recognize({ text, today, defaultCurrency })

test('offline OCR matches the final total to its merchant and optional card', async () => {
  const receipt = 'Kai Coffee\n2026-12-26\n小计 $10.00\nTotal $12.34\nVISA **** 0321'
  assert.deepEqual(await parse(receipt), {
    merchant: 'Kai Coffee',
    amount: '12.34',
    currency: 'USD',
    date: '2026-12-26',
    category: 'dining',
    type: 'expense',
    status: 'posted',
    cardLast4: '0321',
    note: '',
    needsReview: false,
    method: 'local',
  })
  const chinese = await parse('全家便利店\n2026年12月21日\n小计98元\n优惠4元\n实付94元\n信用卡尾号1234')
  assert.equal(chinese.amount, '94')
  assert.equal(chinese.date, '2026-12-21')
  assert.equal(chinese.currency, 'CNY')
  assert.equal(chinese.cardLast4, '1234')
  assert.equal((await parse('星巴克\n实付金额(元): 12.55')).currency, 'CNY')
  assert.equal((await parse('Uber\nMar 23, 2025\nTotal $22.34')).date, '2025-03-23')
})

test('quick text accepts different units, conventions and precision without a card', async () => {
  for (const [text, currency, amount] of [
    ['Starbucks $5.35', 'USD', '5.35'],
    ['星巴克 35元', 'CNY', '35'],
    ['Café €1.234,56', 'EUR', '1234.56'],
    ['Tokyo Metro JPY ¥1,300', 'JPY', '1300'],
    ['Hotel HK$2,340.00', 'HKD', '2340.00'],
    ['Taxi 2.350 KWD', 'KWD', '2.350'],
    ['Train £12.34', 'GBP', '12.34'],
  ]) {
    const result = await parse(text)
    assert.equal(result.currency, currency, text)
    assert.equal(result.amount, amount, text)
    assert.equal(result.cardLast4, '', text)
  }
  const unspecified = await parse('昨天午餐 35', 'CAD')
  assert.equal(unspecified.currency, 'CAD')
  assert.equal(unspecified.date, '2026-12-26')
  assert.equal(unspecified.needsReview, true)
  assert.equal(unspecified.dateNeedsReview, undefined)
})

test('local dates distinguish explicit dates from fallbacks and uncertain dates', async () => {
  for (const [source, expected] of [
    ['今天', today],
    ['Today', today],
    ['Yesterday', '2026-12-26'],
    ['2026-12-27', today],
    ['23/12/2026', '2026-12-23'],
    ['12/23/2026', '2026-12-23'],
    ['2024-02-29', '2024-02-29'],
  ]) {
    const item = await parse('Coffee\n' + source + '\nTotal $8')
    assert.equal(item.date, expected, source)
    assert.equal(item.dateNeedsReview, undefined, source)
    assert.equal(item.needsReview, false, source)
  }
  for (const [source, expected] of [
    ['', today],
    ['2026-02-29', today],
    ['Feb 31, 2026', today],
    ['1899-12-25', today],
    ['2026-12-28', today],
    ['03/04/2026', '2026-03-04'],
    ['2026-04-10\n2026-04-11', '2026-04-10'],
    ['Sent: Nov 30, 2026\nCheck-in: Dec 17, 2026', '2026-11-30'],
    ['Check-in: Dec 17, 2026\nCancellation: 2026-12-15', today],
  ]) {
    const item = await parse('Hotel\n' + source + '\nTotal $8')
    assert.equal(item.date, expected, source)
    assert.equal(item.dateNeedsReview, true, source)
    assert.equal(item.needsReview, true, source)
  }
})

test('a US restaurant ticket can use the printed Ordered timestamp and final total', async () => {
  const receipt = [
    'Sample Bistro',
    'Seattle,WA 98101',
    'Table 7',
    'Guest Count: 2',
    'Ordered： 8/4/26 1:06 PM',
    'Pre-discount Subtotal $25.00',
    'Discount Total - $5.00',
    'Subtotal $20.00',
    'Tip Included (18.00%)',
    '$3.60',
    'Tax $2.00',
    'Total $25.60',
    'Suggested Additional Tip：',
    '+ 2%： (Tip $0.50 Total $26.10)',
    '+ 3%： (Tip $0.75 Total $26.35)',
  ].join('\n')
  for (const text of [receipt, receipt.replace('8/4/26', '08/04/2026')]) {
    const item = await parse(text)
    assert.equal(item.date, '2026-08-04')
    assert.equal(item.dateNeedsReview, undefined)
    assert.equal(item.needsReview, false)
    assert.equal(item.amount, '25.60')
    assert.equal(item.currency, 'USD')
    assert.equal(item.category, 'dining')
  }
})

test('local short dates respect printed formats and retain genuine date warnings', async () => {
  for (const [line, date, review] of [
    ['Ordered: 8/4/26 1:06 PM', '2026-08-04', true],
    ['Order ID 12345\nOrdered: 8/4/26', '2026-08-04', true],
    ['Seattle WA 98101\nOrdered: 8/4/26', '2026-08-04', false],
    ['Seattle, WA 98101\nOrdered: 8/4/26\nPayment date: 8/5/26', '2026-08-05', false],
    ['DD/MM/YY\nOrdered: 8/4/26', '2026-04-08', false],
    ['MM/DD/YY\nOrdered: 8/4/26', '2026-08-04', false],
    ['Seattle, WA 98101\nOrdered: 2/29/26', today, true],
    ['Seattle, WA 98101\nOrdered: 8/4/27', today, true],
    ['Seattle, WA 98101\nOrdered: 8/4/26\nOrdered: 8/5/26', '2026-08-04', true],
    ['Seattle, WA 98101\nSent: 8/4/26\nCheck-in: 8/6/26', '2026-08-04', true],
  ]) {
    const item = await parse('Cafe\n' + line + '\nTotal USD $10.00')
    assert.equal(item.date, date, line)
    assert.equal(!!item.dateNeedsReview, review, line)
  }
})

test('booking status, refunds, income and personal share are distinct', async () => {
  assert.equal((await parse('Hilton\nReservation confirmed\nTotal: $600\nPay at property')).status, 'pending')
  assert.equal((await parse('Hilton\nYou will be charged at check-in\nTotal: $600')).status, 'pending')
  assert.equal((await parse('酒店预订\n已支付 300元')).status, 'posted')
  assert.equal((await parse('酒店预订\n尚未支付 300元')).status, 'pending')
  assert.equal((await parse('工资收入 5600 元')).type, 'income')
  assert.equal((await parse('今天吃饭花了86刀，AA之后我自己付43，用的Amex')).amount, '43')
  const refund = await parse('Amazon\nRefund issued €400,00\nAmount paid €600,00')
  assert.equal(refund.amount, '400.00')
  assert.equal(refund.type, 'refund')
})

test('no amounts from card numbers, dates, IDs, zero totals or competing charges', async () => {
  for (const text of [
    'Visa ending in 1111',
    'Order # 123456',
    '2026-03-03\n18:12',
    '验证码 5624',
    'Item $45.20\nTotal $0.00',
    'Total $45.20\nTotal $11.50',
    'Subtotal $14.30\nTax $1.23',
    'Total $12.001',
    'Get $20 off your next order!',
    'You saved $20!',
  ])
    await assert.rejects(parse(text), /金额/, text)
  await assert.rejects(parse('Your order has been canceled.\nTotal $44.85'), /取消/)
  await assert.rejects(recognize({ image: { mime: 'image/png', bytes: Buffer.alloc(0) }, today }), /文字/)
})

const apiKey = 'mock-key'
const aiReceipt = {
  merchant: 'Kai',
  amount: '70.25',
  currency: 'USD',
  date: today,
  category: 'other',
  type: 'expense',
  status: 'posted',
  cardLast4: '1234',
  note: '',
  needsReview: false,
}
function responseFor(result) {
  return Response.json({
    status: 'completed',
    output: [
      { type: 'reasoning' },
      {
        type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify({ dateOrder: 'unknown', ...result }) }],
      },
    ],
  })
}

test('vision uses a strict schema, masks text PANs, and reads the raw Responses API shape', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    responseFor({ ...aiReceipt, dateSource: 'explicit' })
  )
  const image = { mime: 'image/png', bytes: Buffer.from('test-image') }
  const result = await recognize({ text: 'Card 4111 1111 1111 1234', image, today, apiKey })
  assert.deepEqual(result, { ...aiReceipt, method: 'ai' })
  const [url, options] = request.mock.calls[0].arguments
  const body = JSON.parse(options.body)
  assert.equal(url, 'https://api.openai.com/v1/responses')
  assert.equal(options.headers.Authorization, 'Bearer ' + apiKey)
  assert.equal(body.store, false)
  assert.equal(body.model, DEFAULT_MODEL)
  assert.equal(body.text.format.strict, true)
  const { schema } = body.text.format
  assert.deepEqual(schema.properties.date.type, ['string', 'null'])
  assert.ok(schema.required.includes('dateSource'))
  assert.deepEqual(schema.properties.dateSource.enum, ['explicit', 'inferred', 'unknown'])
  assert.deepEqual(schema.properties.dateOrder.enum, ['MDY', 'DMY', 'unknown'])
  assert.ok(schema.required.includes('dateOrder'))
  assert.match(body.instructions, /Ordered/)
  assert.deepEqual(body.input[0].content[0], { type: 'input_text', text: 'Card ****1234' })
  assert.equal(body.input[0].content[1].image_url, 'data:image/png;base64,' + image.bytes.toString('base64'))
})

test('AI short dates use receipt order without masking other reasons to review', async (t) => {
  let response
  t.mock.method(globalThis, 'fetch', async () => responseFor(response))
  const image = { mime: 'image/jpeg', bytes: Buffer.from('test-image') }
  for (const [dateOrder, dateSource, date, expected, review] of [
    ['MDY', 'explicit', '8/4/26', '2026-08-04', false],
    ['DMY', 'explicit', '8/4/26', '2026-04-08', false],
    ['unknown', 'explicit', '8/4/26', '2026-08-04', true],
    ['unknown', 'explicit', '12/17/2026', '2026-12-17', false],
    ['MDY', 'inferred', '8/4/26', '2026-08-04', true],
    ['MDY', 'unknown', '8/4/26', today, true],
    ['MDY', 'explicit', '2/29/26', today, true],
    ['MDY', 'explicit', '8/4/27', today, true],
  ]) {
    response = { ...aiReceipt, dateOrder, dateSource, date }
    const item = await recognize({ image, today, apiKey })
    assert.equal(item.date, expected)
    assert.equal(!!item.dateNeedsReview, review)
    assert.equal(item.needsReview, review)
    assert.equal(Object.hasOwn(item, 'dateOrder'), false)
  }
  response = { ...aiReceipt, dateOrder: 'MDY', dateSource: 'explicit', date: '8/4/26', needsReview: true }
  const other = await recognize({ image, today, apiKey })
  assert.equal(other.dateNeedsReview, undefined)
  assert.equal(other.needsReview, true)
})

test('AI dates are validated even when the model omits a review warning', async (t) => {
  let response
  t.mock.method(globalThis, 'fetch', async () => responseFor(response))
  for (const [dateSource, date, expected] of [
    ['unknown', null, today],
    ['unknown', '2026-12-17', today],
    ['inferred', '2026-11-30', '2026-11-30'],
    ['explicit', null, today],
    ['explicit', '2026-02-30', today],
    ['explicit', '2026-17-12', today],
    ['explicit', '12/17/202', today],
    ['explicit', '2027-01-01', today],
  ]) {
    response = { ...aiReceipt, dateSource, date }
    assert.deepEqual(await recognize({ text: 'Hotel reservation', today, apiKey }), {
      ...aiReceipt,
      date: expected,
      needsReview: true,
      dateNeedsReview: true,
      method: 'ai',
    })
  }
})

test('AI errors expose no server secrets and never fall back to posting a guess', async (t) => {
  const call = () => recognize({ text: 'Secret purchase $5', today, apiKey })
  const request = t.mock.method(globalThis, 'fetch', async () =>
    responseFor({ ...aiReceipt, dateSource: 'unknown', amount: null })
  )
  await assert.rejects(call, /金额/)
  request.mock.mockImplementation(async () => Response.json({ status: 'incomplete', raw: apiKey }))
  await assert.rejects(call, /不完整/)
  request.mock.mockImplementation(async () => new Response(apiKey, { status: 401 }))
  await assert.rejects(call, { message: '无法使用 AI 识别，请检查服务器的 API 密钥和权限。' })
  request.mock.mockImplementation(async () => {
    throw new Error(apiKey)
  })
  await assert.rejects(call, { message: '连接 AI 识别服务失败，请稍后重试。' })
})

test('confirmation emails do not post on the delivery or travel date', async () => {
  const order = await parse(
    'Amazon.com\nOrder Confirmation\nArriving January 2, 2027\nOrder Total: $19.87\nPayment method VISA ending in 0054'
  )
  assert.equal(order.date, today)
  assert.equal(order.dateNeedsReview, true)
  assert.equal(order.cardLast4, '0054')
  const ticket = await parse(
    'Delta Air Lines\nDeparture 2027-01-15\nPurchase date: Dec 22, 2026\nAmount Paid USD $320.24'
  )
  assert.equal(ticket.date, '2026-12-22')
  assert.equal(ticket.dateNeedsReview, undefined)
  assert.equal(ticket.amount, '320.24')
  const flight = await parse('Airlines\nFlight confirmation\n2027-01-02\nTotal $90')
  assert.equal(flight.date, today)
  assert.equal(flight.needsReview, true)
})

test('hotel confirmation dates exclude nightly prices even when the stay is in the past', async () => {
  const text = [
    'Kai Hotel',
    'Reservation Confirmation',
    'Check-in 2026-10-14',
    'Check-out 2026-10-16',
    'Amount paid USD 40.00',
    'Daily Rate Details',
    'Wednesday Oct 14, 2026',
    'Thursday Oct 15, 2026',
  ].join('\n')
  const unknown = await parse(text)
  assert.equal(unknown.date, today)
  assert.equal(unknown.dateNeedsReview, true)
  assert.equal(unknown.amount, '40.00')
  assert.equal(unknown.status, 'posted')
  const inferred = await parse('Sent: Sep 30, 2026\n' + text)
  assert.equal(inferred.date, '2026-09-30')
  assert.equal(inferred.dateNeedsReview, true)
  const explicit = await parse(text + '\nPayment date: 2026-09-29')
  assert.equal(explicit.date, '2026-09-29')
  assert.equal(explicit.dateNeedsReview, undefined)
})

test('mobile wallet payment with a signed standalone amount', async () => {
  const item = await parse(
    '微信支付\n付款成功\n星巴克\n-15.00\n支付方式 招商银行信用卡(1234)\n支付时间 2026-12-27 11:43'
  )
  assert.deepEqual(
    [item.merchant, item.amount, item.currency, item.cardLast4],
    ['星巴克', '15.00', 'CNY', '1234']
  )
})
