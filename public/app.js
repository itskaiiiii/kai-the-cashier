import { categories, types, currencies, decimals, displayAmount, recentEntries, report } from './ledger.js'
import {
  esc,
  icon,
  selectOptions,
  styleSelects,
  stepMonth,
  monthLabel,
  examples,
  row,
  overview,
  breakdown,
  upload,
} from './ui.js'

const $ = (selector) => document.querySelector(selector)
const sheet = $('#sheet'),
  feedback = $('#feedback'),
  main = $('#main')
const tabs = { overview: '概览', list: '账单', stats: '统计' }
let data,
  page = 'overview',
  month = '',
  selected = '',
  query = '',
  category = '',
  filter = '',
  preview = false
let timeout,
  attachment,
  busy = false
const activeItems = () => (preview ? examples(data.today) : data.items)
const currenciesInUse = () => [
  ...new Set([data.preferences.currency, ...activeItems().map((i) => i.currency)]),
]
const currencyOptions = (value) => selectOptions(Object.fromEntries(currencies.map((c) => [c, c])), value)
const control = (id, label, content) =>
  `<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${id}">${content}</select></div>`
const button = (action, label, svg, className = '') =>
  `<button type="button" data-action="${action}" class="${className}" aria-label="${label}" title="${label}">${icon(
    svg,
    20
  )}</button>`

async function request(path, method = 'GET', body) {
  const file = body instanceof Blob
  const response = await fetch('/api/' + path, {
    method,
    headers: { 'X-Kai': '1', 'Content-Type': file ? body.type : 'application/json' },
    body: file ? body : JSON.stringify(body),
  })
  const result = await response.json()
  if (response.status === 401 && path !== 'login') {
    login()
    throw Error('请登录账本')
  }
  if (!response.ok) throw Error(result.message || '操作失败，请重试')
  return result
}

function login() {
  data = null
  sheet.close()
  feedback.replaceChildren()
  $('#bar').replaceChildren()
  main.innerHTML = `<form class="panel login" id="login"><img src="/kai.svg" width="56" alt="Kai"><h1>登录我的账本</h1>
    <label>账本密码<input type="password" name="password" autocomplete="current-password" required></label>
    <p class="error"></p><button class="primary">登录</button></form>`
}

async function refresh(keep = false) {
  const wasEmpty = !data?.items.length
  data = await request('ledger')
  if (!month || (wasEmpty && data.items.length && !keep)) month = data.today.slice(0, 7)
  preview = !data.items.length && localStorage.getItem('hidePreview') !== '1'
  if (selected && !currenciesInUse().includes(selected)) selected = ''
  render()
  const id = new URL(location).searchParams.get('edit')
  if (id) {
    history.replaceState(null, '', '/')
    const item = data.items.find((i) => i.id === id)
    item ? editor(item) : toast('未找到这笔账单')
  }
}

function header() {
  $('#bar').innerHTML = `<div class="container top">
    <button class="logo" data-action="overview"><img src="/kai.svg" alt="">Kai</button>
    <nav>${Object.entries(tabs)
      .map(
        ([id, label]) =>
          `<button data-action="${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(
            id
          )}${label}</button>`
      )
      .join('')}</nav>
    <div class="tools">${button('settings', '设置', 'settings', 'round')}
    <button class="dark" data-action="add">${icon('plus', 19)}记一笔</button></div>
  </div>`
}

function render() {
  if (!data) return
  header()
  const items = activeItems()
  const { rates, currency: base } = data.preferences
  const currency = selected || (preview ? 'USD' : base)
  const ratesInUse = selected || preview ? {} : rates
  const filtered = items.filter((i) => !selected || i.currency === selected)
  const thisMonth = filtered.filter((i) => i.date.startsWith(month))
  const lastMonth = filtered.filter(
    (i) =>
      i.date.startsWith(stepMonth(month, -1)) &&
      (!data.today.startsWith(month) || i.date.slice(-2) <= data.today.slice(-2))
  )
  const current = report(thisMonth, currency, ratesInUse)
  const prior = report(lastMonth, currency, ratesInUse)
  const titles = { overview: '我的账本', list: '账单明细', stats: '收支统计' }
  const viewOptions = { '': '综合 · ' + base, ...Object.fromEntries(currenciesInUse().map((c) => [c, c])) }
  const ratesUsed =
    !selected &&
    !preview &&
    thisMonth.some((i) => i.currency !== base && rates[i.currency] && i.status === 'posted')
  const note = current.missing.length
    ? current.missing.join('、') + ' 未设置参考汇率，暂未计入 ' + currency + ' 合计'
    : ratesUsed
    ? '已按参考汇率折算为 ' + base
    : ''
  main.innerHTML = `<div class="container">
    <div class="titlebar">
      <div class="tools"><h1>${titles[page]}</h1>
      ${
        preview
          ? `<button class="preview" data-action="clear-preview" title="关闭示例，开始使用空白账本">示例数据 ${icon(
              'close',
              13
            )}</button>`
          : ''
      }</div>
      <div class="tools controls">
        <button class="picker" data-action="month">${icon('calendar', 16)}${monthLabel(month)}${icon(
    'down',
    14
  )}</button>
        <select class="picker" aria-label="查看币种" id="currencyView" data-caption="${
          selected || !ratesUsed ? currency : '≈ ' + currency
        }">
          ${selectOptions(viewOptions, selected)}
        </select>
      </div>
    </div>
    ${note ? `<button data-action="settings" class="hint">${note} ${icon('next', 14)}</button>` : ''}
    ${
      page === 'overview'
        ? `<div class="dashboard">
      ${overview(current, prior, month, data.today, currency)}
      ${upload(data.recognition)}
      <section class="panel recent"><div class="heading">
        <div class="tools"><h2>最近入账</h2><small>全部月份</small></div>
        <button class="subtle" data-action="list">按月查看 ${icon('next', 14)}</button></div>
        ${rows(recentEntries(filtered), { fullDate: true })}
      </section>
      ${breakdown(current, currency)}
    </div>`
        : page === 'list'
        ? `<section class="panel all-list">
      <div class="filters"><label class="search">${icon(
        'search'
      )}<input type="search" id="search" placeholder="搜索商户、备注、卡号尾号" value="${esc(query)}"></label>
        <select id="category-filter" aria-label="分类">${selectOptions(
          { '': '全部分类', ...categories },
          category
        )}</select>
        <select id="type-filter" aria-label="类型">${selectOptions(
          { '': '全部类型', ...types, pending: '待支付', review: '待核对' },
          filter
        )}</select>
        <button class="secondary" data-action="export">${icon('download', 16)}导出</button>
      </div><div id="results">${rows(matching())}</div>
    </section>`
        : `<div class="summary">${[
            ['支出', current.expenses],
            ['收入', current.income],
            ['退款', current.refunds],
            ['净支出', current.expenses - current.refunds],
          ]
            .map(
              ([key, val]) =>
                `<article class="panel">${key}<strong>${displayAmount(val, currency)}</strong></article>`
            )
            .join('')}</div>
    <div class="dashboard stats">${overview(current, prior, month, data.today, currency)}${breakdown(
            current,
            currency,
            true
          )}</div>
    ${totalsByCurrency(thisMonth)}`
    }
    ${preview ? '<p class="footnote">示例仅供预览。记下第一笔后，页面将自动切换到你的账本。</p>' : ''}
  </div>`
  styleSelects(main)
}

function totalsByCurrency(items) {
  return `<section class="panel native"><div class="heading"><h2>原币收支</h2><small>不含待支付</small></div>
    ${
      [...new Set(items.map((i) => i.currency))]
        .map((c) => {
          const totals = report(
            items.filter((i) => i.currency === c),
            c
          )
          return `<div><b>${c}</b><span>支出 ${displayAmount(
            totals.expenses,
            c
          )}</span><span>收入 ${displayAmount(totals.income, c)}</span><span>退款 ${displayAmount(
            totals.refunds,
            c
          )}</span></div>`
        })
        .join('') || '<p class="empty">本月还没有账单</p>'
    }</section>`
}

function matching() {
  const search = query.trim().toLowerCase()
  return activeItems().filter(
    (i) =>
      i.date.startsWith(month) &&
      (!category || i.category === category) &&
      (!selected || i.currency === selected) &&
      (!filter || filter === i.type || filter === i.status || (filter === 'review' && i.needsReview)) &&
      (!search || [i.merchant, i.note, i.cardLast4].join(' ').toLowerCase().includes(search))
  )
}

function rows(items, options) {
  return (
    items.map((i) => row(i, data.today, options)).join('') ||
    `<div class="empty">没有符合条件的账单<button data-action="add" class="subtle">${icon(
      'plus',
      15
    )}记一笔</button></div>`
  )
}

function modal(title, content) {
  sheet.innerHTML = `<div class="heading"><h2 id="sheetTitle">${title}</h2>${button(
    'close',
    '关闭',
    'close',
    'round'
  )}</div>${content}`
  styleSelects(sheet)
  sheet.setAttribute('aria-labelledby', 'sheetTitle')
  if (!sheet.open) sheet.showModal()
  sheet.scrollTop = 0
}

function toast(message, id) {
  clearTimeout(timeout)
  feedback.innerHTML = `<div>${icon('check', 18)}<span>${esc(message)}</span>${
    id ? `<button data-action="edit" data-id="${id}">修改</button>` : ''
  }${button('dismiss', '关闭', 'close')}</div>`
  timeout = setTimeout(() => feedback.replaceChildren(), id ? 10000 : 4000)
}

function monthPicker(year = +month.slice(0, 4)) {
  modal(
    '选择月份',
    `<div class="year" data-year="${year}">${button(
      'prev',
      '上一年',
      'prev',
      'round'
    )}<b>${year} 年</b>${button('next', '下一年', 'next', 'round')}</div>
    <div class="months">${Array.from({ length: 12 }, (_, index) => {
      const key = year + '-' + String(index + 1).padStart(2, '0')
      return `<button data-action="pick" class="${key === month ? 'dark' : ''}" data-key="${key}">${
        index + 1
      } 月</button>`
    }).join('')}</div><button class="wide secondary" data-action="pick" data-key="${data.today.slice(
      0,
      7
    )}">回到本月</button>`
  )
}

function recognizeHint() {
  return data.recognition === 'local'
    ? '由 Mac 在本机识别，成功后直接入账。'
    : data.recognition === 'text'
    ? '用本地规则提取金额，成功后直接入账。'
    : '将提交到 OpenAI 识别，成功后直接入账。'
}

function editor(item = {}, warning = '') {
  const sample = item.id?.startsWith('sample')
  const id = sample ? '' : item.id || ''
  const currency = item.currency || data.preferences.currency
  const amount = item.minor ? (item.minor / 10 ** decimals(currency)).toFixed(decimals(currency)) : ''
  const source = { manual: '手动填写', local: '本机识别', ai: 'AI 识别' }[item.method]
  const review = [
    item.dateNeedsReview && '交易日期不确定，请核对下方日期后保存。',
    item.similar && '有一笔相似交易，请检查是否重复。',
  ]
    .filter(Boolean)
    .join('')
  modal(
    sample ? '示例账单' : id ? '修改账单' : '记一笔',
    `<form id="entry" data-id="${id}">
    ${sample ? '<p class="notice">这是示例，修改后可以另存为自己的账单。</p>' : ''}
    ${warning ? `<p class="notice">${esc(warning)}</p>` : ''}
    ${
      !item.id && !attachment
        ? `<div class="add-options">${
            data.recognition !== 'text'
              ? `<button type="button" class="secondary" data-action="upload">${icon(
                  'camera'
                )}拍照 / 上传</button>`
              : ''
          }
      <button type="button" class="secondary" data-action="text">${icon(
        'pen'
      )}文字记账</button></div><p class="muted">${recognizeHint()}</p>`
        : ''
    }
    ${item.needsReview ? `<p class="notice">${review || '请核对识别结果后保存。'}</p>` : ''}
    <label>商户或名称<input name="merchant" required maxlength="120" value="${esc(
      item.merchant
    )}" placeholder="例如 星巴克"></label>
    <div class="fields"><label>金额<input inputmode="decimal" name="amount" required value="${amount}" placeholder="0.00"></label>
      ${control('currency', '币种', currencyOptions(currency))}</div>
    <div class="fields">${control('category', '分类', selectOptions(categories, item.category || 'dining'))}
      ${control('type', '类型', selectOptions(types, item.type || 'expense'))}</div>
    <div class="fields"><label>交易日期<input name="date" type="date" min="1900-01-01" required value="${
      item.date || data.today
    }"></label>
      ${control(
        'status',
        '状态',
        selectOptions({ posted: '已入账', pending: '待支付' }, item.status || 'posted')
      )}</div>
    <label>卡号后四位 <small>选填</small><input name="cardLast4" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${esc(
      item.cardLast4
    )}" placeholder="仅记录尾号"></label>
    <label>备注 <small>选填</small><input name="note" maxlength="500" value="${esc(item.note)}"></label>
    ${
      item.hasImage || attachment
        ? `<details><summary>查看账单图片</summary><img class="receipt" src="${
            attachment ? attachment.url : '/api/entries/' + id + '/image'
          }" alt="账单"></details>`
        : ''
    }
    ${source ? `<small>${source}</small>` : ''}
    <p class="error"></p><div class="tools actions">${
      id ? button('remove', '删除账单', 'trash', 'danger round') : ''
    }
    <button class="primary wide">${id ? '保存修改' : sample ? '另存为我的账单' : '保存账单'}</button></div>
  </form>`
  )
}

function textEntry(value = '', error = '') {
  modal(
    '文字记账',
    `<form id="text-entry"><label>一句话记账，或粘贴收据、邮件正文
    <textarea required autofocus name="text" rows="6" maxlength="32000" placeholder="例如：昨天午餐 38 元，信用卡尾号 1234">${esc(
      value
    )}</textarea></label>
    <p class="muted">${recognizeHint()}</p><p class="error">${esc(error)}</p>
    <button class="primary wide">识别并入账</button></form>`
  )
}

function ratesEditor(currency) {
  const rates = currency === data.preferences.currency ? data.preferences.rates : {}
  const foreign = [...new Set([...data.items.map((i) => i.currency), ...Object.keys(rates)])].filter(
    (c) => c !== currency
  )
  return foreign.length
    ? `<details open><summary>参考汇率</summary>
    <p class="muted">每 1 单位原币折算为多少 ${currency}。此处汇率用于所有月份的估算，留空则分开统计。</p>
    ${foreign
      .map(
        (c) =>
          `<label class="rate">1 ${c} = <input inputmode="decimal" name="rate-${c}" value="${
            rates[c] || ''
          }" placeholder="不折算"> ${currency}</label>`
      )
      .join('')}</details>`
    : ''
}

function settings() {
  const method = data.recognition
  const local = ['text', 'local'].includes(method)
  modal(
    '设置',
    `<form id="settings">
    ${control('base', '本位币', currencyOptions(data.preferences.currency))}
    <p class="muted">未注明币种时按本位币记账。更换本位币后需重新填写汇率。</p>
    <div id="rates">${ratesEditor(data.preferences.currency)}</div>
    <details><summary>识别方式 · ${
      local ? (method === 'local' ? 'Mac 本机' : '本地文字') : esc(method)
    }</summary>
      <p class="muted">${recognizeHint()}${
      local
        ? ' 在 .env 配置 OPENAI_API_KEY 并重启，可启用云端 AI。届时图片和文字会发送给 OpenAI。'
        : ' 图片内容不会自动打码。'
    }</p>
      <p class="muted">账单与上传的图片保存在服务器本地。文字输入只保留提取出的字段。</p>
    </details>
    <details><summary>iPhone 快捷指令</summary><p class="muted">使用手机能访问的账本地址，末尾加上 /api/capture。令牌只用于新增账单，请勿分享。</p>
      <a href="/iphone" target="_blank" rel="noopener">安装说明与邮件自动化 ${icon('upRight', 15)}</a>
      <button type="button" class="secondary wide" data-action="token">显示令牌</button>
      <div id="token"></div>
    </details>
    ${
      !data.items.length
        ? `<button class="subtle" type="button" data-action="toggle-preview">${
            preview ? '关闭' : '显示'
          }示例数据</button>`
        : ''
    }
    <p class="error"></p><button class="wide primary">保存设置</button>
    ${
      data.requiresLogin
        ? '<button class="wide secondary" type="button" data-action="logout">退出登录</button>'
        : ''
    }
  </form>`
  )
}

function clearAttachment() {
  if (attachment) URL.revokeObjectURL(attachment.url)
  attachment = null
}

function resetFilters() {
  query = category = filter = ''
}

async function afterSave(id, message) {
  localStorage.setItem('hidePreview', '1')
  sheet.close()
  clearAttachment()
  selected = ''
  resetFilters()
  await refresh(true)
  const saved = data.items.find((i) => i.id === id)
  if (saved) {
    month = saved.date.slice(0, 7)
    render()
  }
  toast(message, id)
}

async function capture(body) {
  if (busy) return
  busy = true
  modal(
    '正在识别',
    `<div class="working"><img src="/kai.svg" alt="" width="54"><p>${recognizeHint()}</p></div>`
  )
  try {
    const result = await request('capture', 'POST', body)
    await afterSave(result.transaction.id, result.message)
  } catch (error) {
    if (!data) return
    if (body.text) textEntry(body.text, error.message)
    else {
      clearAttachment()
      attachment = { file: body, url: URL.createObjectURL(body) }
      editor({}, error.message + ' 可以手动填写并保留图片。')
    }
  } finally {
    busy = false
  }
}

async function processFile(files) {
  if (!data || !files.length || busy) return
  if (files.length > 1) return modal('一次只能记一笔', '<p>请一次选择一张账单图片。</p>')
  let file = files[0]
  try {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) throw Error('请选择照片或截图。')
    // Re-encode camera images to drop EXIF metadata and reduce payload size.
    if (file.type !== 'image/png' || file.size > 10 * 1024 * 1024) {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 2800 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      file = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    }
    if (!file || file.size > 10 * 1024 * 1024) throw Error('图片过大，请裁剪后再上传。')
  } catch {
    return modal('无法读取图片', '<p>请换用 10 MB 以内的 JPEG、PNG 或 WebP 图片。也可以截图后再分享。</p>')
  }
  await capture(file)
}

function exportCsv() {
  const items = matching()
  if (!items.length) return modal('导出账单', '<p>当前筛选条件下没有账单。</p>')
  const safe = (value) =>
    '"' +
    String(value ?? '')
      .replace(/^\s*[=+\-@]/, (m) => "'" + m)
      .replaceAll('"', '""') +
    '"'
  const lines = items.map((i) =>
    [
      i.date,
      i.merchant,
      types[i.type],
      categories[i.category],
      (i.minor / 10 ** decimals(i.currency)).toFixed(decimals(i.currency)),
      i.currency,
      i.cardLast4,
      i.status === 'posted' ? '已入账' : '待支付',
      i.note,
    ]
      .map(safe)
      .join(',')
  )
  const url = URL.createObjectURL(
    new Blob(['\ufeff日期,商户,类型,分类,金额,币种,卡号尾号,状态,备注\r\n' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    })
  )
  const link = document.createElement('a')
  link.href = url
  link.download = 'Kai-' + (preview ? '示例-' : '') + month + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

async function action(name, { key, id }, target) {
  if (name === 'dismiss') return feedback.replaceChildren()
  if (name === 'close') {
    sheet.close()
    clearAttachment()
    return
  }
  if (busy || !data) return
  if (Object.hasOwn(tabs, name)) {
    page = name
    resetFilters()
    render()
    window.scrollTo(0, 0)
    return
  }
  switch (name) {
    case 'upload':
      $('#file').click()
      break
    case 'text':
      textEntry()
      break
    case 'add':
      editor()
      break
    case 'settings':
      settings()
      break
    case 'logout':
      await request('logout', 'POST')
      login()
      break
    case 'token': {
      const result = await request('token', 'POST')
      $(
        '#token'
      ).innerHTML = `<label>专用记账令牌<input readonly value="${result.token}" aria-label="专用记账令牌"></label>`
      $('#token input').select()
      target.hidden = true
      break
    }
    case 'month':
      monthPicker()
      break
    case 'next':
    case 'prev':
      monthPicker(Math.max(1900, Math.min(9999, +$('.year').dataset.year + (name === 'next' ? 1 : -1))))
      break
    case 'pick':
      month = key
      sheet.close()
      render()
      break
    case 'category':
      page = 'list'
      resetFilters()
      category = key
      render()
      break
    case 'edit': {
      const item = activeItems().find((i) => i.id === id)
      if (item) editor(item)
      feedback.replaceChildren()
      break
    }
    case 'remove': {
      const { id } = $('#entry').dataset
      modal(
        '删除这笔账单？',
        `<p>账单和随附的图片将一并删除。</p><div class="fields">
        <button class="secondary" data-action="edit" data-id="${id}">取消</button>
        <button class="dark" data-action="confirm-delete" data-id="${id}">确认删除</button></div>`
      )
      break
    }
    case 'confirm-delete':
      await request('entries/' + id, 'DELETE')
      sheet.close()
      await refresh(true)
      toast('已删除账单')
      break
    case 'toggle-preview':
    case 'clear-preview':
      localStorage.setItem('hidePreview', preview ? '1' : '0')
      preview = !preview
      selected = ''
      sheet.close()
      resetFilters()
      month = data.today.slice(0, 7)
      render()
      break
    case 'export':
      exportCsv()
      break
  }
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]')
  if (target) action(target.dataset.action, target.dataset, target).catch(handleError)
})
document.addEventListener('input', (event) => {
  if (event.target.id === 'search') {
    query = event.target.value
    $('#results').innerHTML = rows(matching())
  }
})
document.addEventListener('change', (event) => {
  const { id, value } = event.target
  if (id === 'base') {
    $('#rates').innerHTML = ratesEditor(value)
    return
  }
  if (id === 'file') {
    processFile(event.target.files).catch(handleError)
    event.target.value = ''
    return
  }
  if (id === 'currencyView') selected = value
  else if (id === 'category-filter') category = value
  else if (id === 'type-filter') filter = value
  else return
  render()
})
document.addEventListener('paste', (event) => {
  if (!data || sheet.open || event.target.closest('input,textarea')) return
  if (event.clipboardData.files.length) {
    event.preventDefault()
    processFile(event.clipboardData.files).catch(handleError)
  }
})
document.addEventListener('dragover', (event) => {
  event.preventDefault()
  if (!sheet.open) $('#drop')?.classList.add('hover')
})
document.addEventListener('dragleave', () => $('#drop')?.classList.remove('hover'))
document.addEventListener('drop', (event) => {
  event.preventDefault()
  $('#drop')?.classList.remove('hover')
  if (!sheet.open) processFile(event.dataTransfer.files).catch(handleError)
})

async function submit(form) {
  const body = Object.fromEntries(new FormData(form))
  if (form.id === 'login') {
    await request('login', 'POST', body)
    await refresh()
    return
  }
  if (form.id === 'text-entry') return capture(body)
  if (form.id === 'settings') {
    const rates = Object.fromEntries(
      Object.entries(body)
        .filter(([k, v]) => k.startsWith('rate-') && v.trim())
        .map(([k, v]) => [k.slice(5), v.trim()])
    )
    await request('settings', 'PUT', { currency: body.base, rates })
    sheet.close()
    selected = ''
    await refresh(true)
    toast('设置已保存')
    return
  }
  if (form.id === 'entry') {
    const id = form.dataset.id
    if (attachment && !id) {
      body.image = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = () => reject(Error('无法读取图片'))
        reader.readAsDataURL(attachment.file)
      })
    }
    const item = await request(id ? 'entries/' + id : 'entries', id ? 'PUT' : 'POST', body)
    await afterSave(item.id, id ? '已保存修改' : item.status === 'posted' ? '已入账' : '已记录待支付')
  }
}

function handleError(error) {
  const message = error instanceof TypeError ? '无法连接到账本，请检查网络后重试' : error.message
  const line = sheet.open ? sheet.querySelector('.error') : main.querySelector('.error')
  if (line) line.textContent = message
  else modal('操作未完成', `<p>${esc(message)}</p>`)
}

document.addEventListener('submit', (event) => {
  event.preventDefault()
  const button = event.submitter
  if (button) button.disabled = true
  submit(event.target)
    .catch(handleError)
    .finally(() => {
      if (button) button.disabled = false
    })
})
sheet.addEventListener('cancel', () => clearAttachment())
sheet.addEventListener('click', (event) => {
  if (event.target === sheet && !busy) {
    const rect = sheet.getBoundingClientRect()
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      sheet.close()
      clearAttachment()
    }
  }
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && data && !sheet.open && !busy) refresh(true).catch(handleError)
})
refresh().catch(handleError)
