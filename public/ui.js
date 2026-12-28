import { categories, displayAmount, types, dateKey } from './ledger.js'

const paths = {
  overview:
    '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  list: '<path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-3.5-2-3.5 2-3.5-2zM9 8h6m-6 5h5"/>',
  stats: '<path d="M10 3a9 9 0 1 0 11 11H10ZM14 2.5A9 9 0 0 1 21.5 10H14Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  prev: '<path d="m15 6-6 6 6 6"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  settings:
    '<path d="m9.5 3 .6-1h3.8l.8 2.4 2.2 1.2 2.4-.4 2 3.5-1.7 1.9v2.8l1.7 1.9-2 3.5-2.4-.4-2.2 1.2-.8 2.4h-3.8l-.8-2.4-2.2-1.2-2.4.4-2-3.5 1.7-1.9v-2.8L2.7 8.7l2-3.5 2.4.4 2.2-1.2z"/><circle cx="12" cy="12" r="3.6"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>',
  camera:
    '<path d="M4 6.5h3.5L9 4h6l1.5 2.5H20a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
  pen: '<path d="M4 20h4l12-12c2-2-2-6-4-4L4 16ZM14 6l4 4"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M3 16v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  dining: '<path d="M3 3v6q0 3 3 3h2q3 0 3-3V3M7 3v18m13 0V3q-5 2-5 11h5"/>',
  groceries: '<path d="M2 3h3l3 13h11l3-10H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  shopping: '<path d="M5 7h14l2 14H3ZM9 10V6a3 3 0 0 1 6 0v4"/>',
  transport: '<path d="M3 18v-6l3-7h12l3 7v6ZM4 11h16M6 15h2m8 0h2M5 18v2m14-2v2"/>',
  travel: '<path d="m3 9 2-1 7 2 6-6q4-1 3 3l-6 6 2 7-2 1-4-6-4 3v3l-2-2-2-2h3l3-4z"/>',
  home: '<path d="m3 10 9-8 9 8v11h-6v-7H9v7H3Z"/>',
  health: '<path d="M12 21 4 13C-2 6 7 0 12 7c5-7 14-1 8 6Z"/>',
  entertainment:
    '<path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>',
  other: '<circle cx="12" cy="12" r="9"/><path d="M8 12h.1M12 12h.1M16 12h.1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  upRight: '<path d="m6 18 12-12M7 6h11v11"/>',
  downRight: '<path d="m6 6 12 12M7 18h11V7"/>',
  trash: '<path d="M3 6h18m-16 0 1 15h12l1-15M9 6V3h6v3M10 10v7m4-7v7"/>',
  upload: '<path d="M12 16V3M6 9l6-6 6 6M4 16v3q0 2 2 2h12q2 0 2-2v-3"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
}
export function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${
    paths[name] || paths.other
  }</svg>`
}
export const esc = (value) =>
  String(value ?? '').replace(
    /[&"<>']/g,
    (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;', "'": '&#39;' }[c])
  )
export const selectOptions = (options, value) =>
  Object.entries(options)
    .map(
      ([key, label]) =>
        `<option value="${esc(key)}" ${value === key ? 'selected' : ''}>${esc(label)}</option>`
    )
    .join('')
export function stepMonth(month, n) {
  const [year, m] = month.split('-').map(Number)
  return dateKey(new Date(year, m - 1 + n, 1)).slice(0, 7)
}
export const monthLabel = (month) => `${month.slice(0, 4)} 年 ${Number(month.slice(-2))} 月`

export function releaseInfo(release) {
  if (!release) return ''
  const { version, commit, updatedAt } = release
  const label = typeof version === 'string' && version.trim() ? ' v' + esc(version.trim()) : ''
  const revision =
    typeof commit === 'string' && /^[a-f0-9]{40}$/i.test(commit)
      ? ` · <span title="提交号 ${commit}">${commit.slice(0, 7)}</span>`
      : ''
  const date = typeof updatedAt === 'string' && new Date(updatedAt)
  let updated = ''
  if (date && Number.isFinite(date.getTime())) {
    const local = dateKey(date) + ' ' + date.toTimeString().slice(0, 5)
    updated = `<span>更新时间 <time datetime="${date.toISOString()}">${local}</time></span>`
  }
  if (!label && !revision && !updated) return ''
  return `<footer class="release muted"><span>Kai${label}${revision}</span>${updated}</footer>`
}

export const colors = {
  dining: '#ff8045',
  shopping: '#a89ae7',
  travel: '#70aaf7',
  transport: '#77b8ed',
  groceries: '#64c2a6',
  home: '#ffbf50',
  health: '#ec8b9e',
  entertainment: '#81acc0',
  other: '#bebab2',
}
const shades = {
  dining: '#de6228',
  shopping: '#8064ca',
  travel: '#437ddd',
  transport: '#3f84c8',
  groceries: '#229678',
  home: '#b28022',
  health: '#cd506d',
  entertainment: '#45849e',
  other: '#827c74',
}

// Preview entries only live in the browser while the ledger is empty.
export function examples(today) {
  const merchants = [
    ['Blue Bottle Coffee', 'dining', 675, '1005'],
    ['Apple Store', 'shopping', 12900, '0418'],
    ['Uber', 'transport', 2340, '1005'],
    ['Whole Foods Market', 'groceries', 8563, ''],
    ['MUJI', 'shopping', 3290, '0418'],
    ['Chipotle', 'dining', 1862, '1005'],
    ['Trader Joe’s', 'groceries', 4271, ''],
    ['Din Tai Fung', 'dining', 7560, '1005'],
    ['Lyft', 'transport', 2117, '0418'],
    ['IKEA', 'home', 6591, '0418'],
    ['Starbucks', 'dining', 599, '1005'],
  ]
  const items = []
  const pattern = [
    0, 64, 82, 50, 113, 96, 168, 93, 66, 122, 83, 148, 126, 187, 94, 72, 108, 88, 155, 138, 109, 86, 141, 197,
    132, 75, 135,
  ]
  const month = today.slice(0, 7)
  for (const offset of [0, -1]) {
    const last = offset
      ? new Date(+month.slice(0, 4), +month.slice(-2) - 1, 0).getDate()
      : Number(today.slice(-2))
    for (let d = last; d >= 1; d--) {
      const index = last - d
      const entries =
        !offset && index < 3
          ? [
              [0, 1],
              [2, 3],
              [4, 5],
            ][index]
          : [(index % 9) + 2]
      for (const i of entries) {
        const [merchant, category, price, cardLast4] = merchants[i]
        const minor = index < 3 && !offset ? price : pattern[d % pattern.length] * 100 + (price % 100)
        items.push({
          merchant,
          category,
          cardLast4,
          currency: 'USD',
          status: 'posted',
          type: 'expense',
          minor,
          id: 'sample' + items.length,
          date: stepMonth(month, offset) + '-' + String(d).padStart(2, '0'),
        })
      }
    }
  }
  return items
}

export function row(item, today, { fullDate = false } = {}) {
  const { type, status, merchant, minor, currency, category, date, cardLast4 } = item
  const label = fullDate
    ? date
    : date === today
    ? '今天'
    : `${Number(date.slice(5, 7))} 月 ${Number(date.slice(-2))} 日`
  const badges = [
    status === 'pending' && '待支付',
    item.dateNeedsReview && '日期待核对',
    item.similar && '可能重复',
    item.needsReview && !item.dateNeedsReview && !item.similar && '待核对',
  ].filter(Boolean)
  if (!badges.length && type !== 'expense') badges.push(types[type])
  return `<button type="button" class="row" data-action="edit" data-id="${item.id}">
    <span class="cat" style="background:${colors[category]}22;color:${shades[category]}">${icon(
    category,
    21
  )}</span>
    <span class="merchant"><b>${esc(merchant)}</b><small><span>${label}<span class="mobile-category"> · ${
    categories[category]
  }</span></span>${badges.map((badge) => `<em>${badge}</em>`).join('')}</small></span>
    <span class="desktop-category">${categories[category]}</span>
    <span class="card-no">${cardLast4 ? icon('card', 16) + ' ' + cardLast4 : '—'}</span>
    <strong class="${type === 'expense' ? '' : 'positive'}">${type === 'expense' ? '−' : '+'}${displayAmount(
    minor,
    currency
  )}</strong>
    ${icon('next', 15)}
  </button>`
}

function chart(days, month, today, currency) {
  const last = new Date(+month.slice(0, 4), +month.slice(-2), 0).getDate()
  const n = today.startsWith(month) ? +today.slice(-2) : last
  const values = Array.from({ length: n }, (_, i) => days[String(i + 1).padStart(2, '0')] || 0)
  const max = Math.max(1, ...values)
  const unit = 10 ** Math.floor(Math.log10(max / 3))
  const step = Math.ceil(max / 3 / unit) * unit
  const points = values.map((v, i) => [(i * 600) / (last - 1), 135 - (v / step) * 45])
  const line = points.reduce((d, [x, y], i) => {
    if (!i) return `M0 ${y}`
    const [prev, py] = points[i - 1],
      pad = (x - prev) / 2.4
    return d + ` C${prev + pad} ${py} ${x - pad} ${y} ${x} ${y}`
  }, '')
  const [lastX, lastY] = points.at(-1)
  const ticks = [1, 5, 10, 15, 20, 25, last]
  const axis = [3, 2, 1, 0]
    .map(
      (v) =>
        `<span>${Number(displayAmount(step * v, currency, false).replaceAll(',', '')).toLocaleString(
          'en-US',
          { notation: 'compact' }
        )}</span>`
    )
    .join('')
  return `<div class="plot">
    <div class="axis">${axis}</div>
    <div class="plot-area">
      <svg class="curve" viewBox="0 0 600 135" preserveAspectRatio="none" aria-label="每日支出折线图">
        <defs><linearGradient x1="0" x2="0" y1="0" y2="1" id="shade"><stop stop-color="#ff8b44" stop-opacity=".29"/><stop offset="100%" stop-color="#ffac6e" stop-opacity=".035"/></linearGradient></defs>
        ${[0, 45, 90, 135]
          .map(
            (y) =>
              `<path d="M0 ${y}H600" fill="none" stroke="#e6e5e0" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>`
          )
          .join('')}
        <path d="${line} L${lastX} 135 H0Z" fill="url(#shade)"/>
        <path d="${line}" fill="none" stroke="#ff7436" stroke-width="2.8" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
      </svg>
      <i class="dot" style="left:${lastX / 6}%;top:${lastY / 1.35}%"></i>
      ${points
        .map(
          ([x, y], i) =>
            `<span class="hit" style="left:${x / 6}%;width:${100 / (last - 1)}%"><span class="tip ${
              i < 4 ? 'first' : i > last - 5 ? 'last' : ''
            }" style="top:${y / 1.35}%">${i + 1} 日 · ${displayAmount(values[i], currency)}</span></span>`
        )
        .join('')}
      <div class="ticks">${ticks
        .map((d) => `<span style="left:${(100 * (d - 1)) / (last - 1)}%">${d}</span>`)
        .join('')}</div>
    </div>
  </div>`
}

export function overview(current, prior, month, today, currency) {
  const diff = prior.expenses ? (current.expenses - prior.expenses) / prior.expenses : null
  const comparable = !prior.missing.length && !current.missing.length && diff !== null
  return `<section class="panel trend">
    <div class="heading"><h2>${
      today.startsWith(month) ? '本月支出' : Number(month.slice(-2)) + ' 月支出'
    }</h2><span class="legend"><i></i>每日支出</span></div>
    <div class="total">${displayAmount(current.expenses, currency)}</div>
    <div class="comparison">${
      comparable
        ? `<span class="change ${diff > 0 ? 'more' : ''}">${icon(
            diff > 0 ? 'upRight' : 'downRight',
            14
          )}${Math.abs(diff * 100).toFixed(1)}%</span>较上月${today.startsWith(month) ? '同期' : ''}`
        : '已入账 ' + current.count + ' 笔 · ' + currency
    }
    </div>
    ${chart(current.days, month, today, currency)}
  </section>`
}

export function breakdown(summary, currency, detail = false) {
  const groups = Object.entries(summary.byCategory).sort((a, b) => b[1] - a[1])
  let offset = 0
  const slices = groups.map(([key, amount]) => {
    const pct = (amount / summary.expenses) * 100
    const ring = `<circle cx="60" cy="60" r="50" pathLength="100" fill="none" stroke="${
      colors[key]
    }" stroke-width="17" stroke-dasharray="${
      groups.length === 1 ? 100 : Math.max(0.05, pct - 0.7)
    } 100" stroke-dashoffset="${-offset}" transform="rotate(-90 60 60)"><title>${
      categories[key]
    } · ${displayAmount(amount, currency)}</title></circle>`
    offset += pct
    return ring
  })
  return `<section class="panel breakdown">
    <div class="heading"><h2>支出分类</h2>${
      detail ? '' : `<button data-action="stats" class="subtle">详情 ${icon('next', 14)}</button>`
    }</div>
    ${
      groups.length
        ? `<div class="breakdown-inner"><div class="ring">
       <svg viewBox="0 0 120 120">${slices.join('')}</svg><span><b>${groups.length}</b>个分类</span>
    </div>
    <div class="groups">${groups
      .map(
        ([key, amount]) =>
          `<button data-action="category" data-key="${key}"><i style="background:${colors[key]}"></i>${
            categories[key]
          } ${detail ? `<strong>${displayAmount(amount, currency)}</strong>` : ''}<b>${(
            (amount * 100) /
            summary.expenses
          ).toFixed(1)}%</b></button>`
      )
      .join('')}</div></div>`
        : '<div class="empty">本月还没有支出</div>'
    }
  </section>`
}

export function upload(recognition) {
  return `<section class="panel upload" id="drop">
    <img src="/capture.svg" alt="" draggable="false">
    <h2>智能记账</h2>
    <p>${
      recognition === 'text'
        ? '粘贴账单或确认邮件的文字'
        : recognition === 'local'
        ? '拖入或粘贴小票、账单、邮件截图'
        : '上传账单或邮件截图，由 OpenAI 识别'
    }</p>
    <div class="tools">
    ${
      recognition !== 'text'
        ? `<button class="primary upload-btn" data-action="upload">${icon('camera', 19)}拍照 / 上传</button>`
        : ''
    }
    <button class="secondary" data-action="text">${icon('pen', 17)}文字记账</button>
    </div>
  </section>`
}

// Keep native controls for FormData, change handlers and browsers without popovers.
export function styleSelects(root) {
  if (!HTMLElement.prototype.showPopover) return
  for (const select of root.querySelectorAll('select')) {
    const label = select.labels[0]
    const name = label?.textContent || select.getAttribute('aria-label')
    const isCurrency = ['base', 'currency', 'currencyView'].includes(select.id)
    const searchable = isCurrency && select.options.length > 8
    const names =
      isCurrency && Intl.DisplayNames ? new Intl.DisplayNames('zh-CN', { type: 'currency' }) : null
    const options = Array.from(select.options, ({ value, text }) => ({
      value,
      text,
      detail: value ? names?.of(value) || '' : '',
    }))

    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.id = select.id + '-trigger'
    trigger.className = select.classList.contains('picker') ? 'picker choice' : 'choice'
    trigger.setAttribute('aria-haspopup', 'listbox')
    trigger.setAttribute('aria-expanded', 'false')
    const menu = document.createElement('div')
    menu.className = 'choice-menu'
    menu.id = select.id + '-menu'
    menu.popover = 'auto'
    trigger.setAttribute('aria-controls', menu.id)
    trigger.popoverTargetElement = menu
    select.hidden = true
    if (label) label.htmlFor = trigger.id
    select.after(trigger, menu)

    function update() {
      const { text, detail } = options[select.selectedIndex]
      const caption = select.dataset.caption
      trigger.setAttribute('aria-label', [name, text, detail].filter(Boolean).join('，'))
      trigger.innerHTML =
        '<span>' +
        esc(caption || text) +
        '</span>' +
        (detail && !caption ? '<small>' + esc(detail) + '</small>' : '') +
        icon('down', 15)
    }
    update()
    select.addEventListener('change', update)
    function open() {
      positionMenu(trigger, menu, searchable)
      menu.showPopover()
      trigger.setAttribute('aria-expanded', 'true')
      openOptions({ select, trigger, menu, name, options, searchable })
    }
    // Move focus synchronously so fast keyboard input reaches the new list.
    trigger.addEventListener('click', (event) => {
      event.preventDefault()
      if (menu.matches(':popover-open')) menu.hidePopover()
      else open()
    })
    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (!menu.matches(':popover-open')) open()
      }
    })

    menu.addEventListener('beforetoggle', (event) => {
      if (event.newState !== 'closed') return
      trigger.setAttribute('aria-expanded', 'false')
      menu.replaceChildren()
    })
  }
}

function positionMenu(trigger, menu, searchable) {
  const rect = trigger.getBoundingClientRect()
  const view = window.visualViewport
  const top = (view?.offsetTop || 0) + 10
  const bottom = top + (view?.height || innerHeight) - 20
  const minWidth = searchable ? Math.min(268, trigger.closest('form')?.clientWidth || 268) : 170
  const width = Math.min(innerWidth - 24, Math.max(rect.width, minWidth))
  const aligned = rect.right - width >= 12 ? rect.right - width : rect.left
  const below = bottom - rect.bottom - 7
  const above = rect.top - 7 - top
  const flip = below < 270 && above > below
  const height = Math.min(bottom - top, Math.max(176, flip ? above : below))
  Object.assign(menu.style, {
    width: width + 'px',
    maxHeight: height + 'px',
    left: Math.max(12, Math.min(aligned, innerWidth - width - 12)) + 'px',
    top: flip ? 'auto' : Math.min(rect.bottom + 7, bottom - height) + 'px',
    bottom: flip ? innerHeight - Math.max(rect.top - 7, top + height) + 'px' : 'auto',
  })
}

function openOptions({ select, trigger, menu, name, options, searchable }) {
  const listId = select.id + '-options'
  const search = searchable
    ? `<div class="choice-search">${icon('search', 17)}
    <input type="search" role="combobox" aria-label="搜索币种" aria-autocomplete="list"
      aria-controls="${listId}" aria-expanded="true" placeholder="搜索币种名称或代码" autocomplete="off" spellcheck="false"></div>`
    : ''
  menu.innerHTML =
    search +
    `<div role="listbox" class="choices" tabindex="-1" id="${listId}" aria-label="${esc(name)}"></div>`
  const input = menu.querySelector('input')
  const list = menu.querySelector('.choices')
  let active = -1
  function highlight(index) {
    list.children[active]?.classList.remove('highlight')
    active = index
    const option = list.children[index]
    for (const target of [list, input]) {
      if (!target) continue
      if (option) target.setAttribute('aria-activedescendant', option.id)
      else target.removeAttribute('aria-activedescendant')
    }
    if (!option) return
    option.classList.add('highlight')
    option.scrollIntoView({ block: 'nearest' })
  }
  function showResults() {
    const query = input?.value.trim().toLowerCase() || ''
    const matches = options.filter((o) => (o.text + ' ' + o.detail).toLowerCase().includes(query))
    list.innerHTML =
      matches
        .map(
          ({ value, text, detail }, i) =>
            `<div role="option" id="${listId}-${i}" data-value="${esc(value)}" aria-selected="${
              value === select.value
            }">
       <span>${esc(text)}</span>${detail ? '<small>' + esc(detail) + '</small>' : ''}${icon(
              'check',
              17
            )}</div>`
        )
        .join('') || '<div class="no-match" role="status">没有匹配的币种</div>'
    list.scrollTop = 0
    highlight(!matches.length ? -1 : query ? 0 : select.selectedIndex)
  }
  function choose(option) {
    const previous = select.value
    menu.hidePopover()
    select.value = option.dataset.value
    if (select.value !== previous) select.dispatchEvent(new Event('change', { bubbles: true }))
    // The dashboard filters render new DOM on change.
    document.getElementById(trigger.id)?.focus({ preventScroll: true })
  }
  list.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') list.classList.remove('keyboard')
  })
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[role=option]')
    if (option) choose(option)
  })
  input?.addEventListener('input', showResults)
  const events = new AbortController()
  const { signal } = events
  menu.addEventListener('beforetoggle', () => events.abort(), { once: true })
  menu.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing) return
      list.classList.add('keyboard')
      const key = event.key
      if (key === 'Tab' || key === 'Escape') {
        if (key === 'Escape') event.preventDefault()
        menu.hidePopover()
        trigger.focus({ preventScroll: true })
        return
      }
      if (key === 'Enter' || (key === ' ' && event.target === list)) {
        event.preventDefault()
        if (active !== -1) choose(list.children[active])
      } else if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault()
        if (active !== -1)
          highlight(
            Math.max(0, Math.min(active + (key === 'ArrowDown' ? 1 : -1), list.childElementCount - 1))
          )
      } else if (event.target === list && active !== -1 && (key === 'Home' || key === 'End')) {
        event.preventDefault()
        highlight(key === 'Home' ? 0 : list.childElementCount - 1)
      }
    },
    { signal }
  )
  const place = () => positionMenu(trigger, menu, searchable)
  window.addEventListener('resize', place, { signal })
  window.visualViewport?.addEventListener('resize', place, { signal })
  window.visualViewport?.addEventListener('scroll', place, { signal })
  window.addEventListener(
    'scroll',
    (event) => {
      if (!menu.contains(event.target)) place()
    },
    { capture: true, signal }
  )
  showResults()
  const focus = input && !matchMedia('(pointer:coarse)').matches ? input : list
  focus.focus({ preventScroll: true })
}
