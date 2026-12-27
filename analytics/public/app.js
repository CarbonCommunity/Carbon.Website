const RANGES = [[0, 'Now'], [7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'Year']]
const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)']
const SIZES = ['0', '1-10', '11-25', '26-50', '51-100', 'Over 100']
const FEATURES = {
  webcontrolpanel_serverconnect: 'Control Panel: server connected',
  webcontrolpanel_clientconnect: 'Control Panel: someone signed in',
  admin_module_greet_continue: 'Admin panel: first opened',
  codefling_login: 'Admin panel: Codefling sign-in',
  profiler_started: 'Profiler: started',
  profiler_ended: 'Profiler: finished',
  profiler_tl_started: 'Profiler timeline: started',
  profiler_tl_ended: 'Profiler timeline: finished',
  perms_migration: 'Permissions migrated',
}
const PROBLEMS = { expired: 'Signing in took too long or was started in another tab. Try again.', refused: 'The sign-in could not be confirmed. Try again.' }

const main = document.getElementById('main')
const tip = document.getElementById('tip')
/** What Google calls a value that a server didn't send. Versions of Carbon from before 2027 don't send most of them. */
const UNKNOWN = 'Not sent (older Carbon)'
/** How often the live numbers are fetched again while someone looks at them (ms). */
const REFRESH = 60_000
/** What the numbers can be narrowed down by. */
const TRAITS = { version: 'Carbon version', channel: 'Git branch', edition: 'Edition', rust: 'Rust version', platform: 'Platform' }
const address = new URLSearchParams(location.search)
let days = RANGES.some(([x]) => x === Number(address.get('days'))) ? Number(address.get('days')) : 0
/** The picked values, for each trait. */
const picked = Object.fromEntries(Object.keys(TRAITS).map((trait) => [trait, new Set(address.getAll(trait).filter(Boolean))]))
/** Every value that was seen, for each trait, most used first. */
const seen = Object.fromEntries(Object.keys(TRAITS).map((trait) => [trait, new Set(picked[trait])]))
const isFiltered = () => Object.values(picked).some((x) => x.size)
let loadedAt = 0

/** Makes an element. Text always goes in as text, as names come from servers. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value)
  }
  node.append(...children.filter((x) => x !== null && x !== undefined))
  return node
}

function svg(tag, props = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value)
  node.append(...children)
  return node
}

const full = (n) => Math.round(n).toLocaleString('en-US')
/** An hour as Google writes it, 2026122614. It counts in the time zone of the property. */
const hourText = (hour, long) => `${long ? `${dayText(dayOf(hour))}, ` : ''}${hour.slice(8)}:00`
const short = (n) => (n < 10_000 ? full(n) : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n))
const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(part / whole < 0.1 ? 1 : 0)}%` : '0%')
/** A part of a whole, or null without a whole. */
const shareOf = (part, whole) => (whole ? part / whole : null)
const shareText = (share) => percent(share, 1)
const dayText = (day, long) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(long && { year: 'numeric' }) })
const kilobytes = (n) => (n < 1024 ? `${full(n)} KB` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} MB` : `${(n / 1024 ** 2).toFixed(1)} GB`)
const longDay = (day) => dayText(day, true)
/** 20261226 as 2026-12-26. */
const dayOf = (text) => `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
const nameOf = (text) => (!text || text === '(not set)' ? UNKNOWN : text)
const duration = (ms) => (ms < 1000 ? `${full(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : ms < 3_600_000 ? `${(ms / 60_000).toFixed(1)} min` : `${(ms / 3_600_000).toFixed(1)} h`)

// ---------- Tooltip ----------

function showTip(x, y, title, rows) {
  tip.replaceChildren(el('div', {}, title), ...rows.map(([value, name, color]) => el('div', {}, color ? el('span', { class: 'key', style: `background:${color}` }) : null, el('strong', {}, value), name)))
  tip.hidden = false
  const { width, height } = tip.getBoundingClientRect()
  tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - width - 8))}px`
  tip.style.top = `${Math.max(8, y - height - 12)}px`
}
const hideTip = () => (tip.hidden = true)

// ---------- Cards ----------

/** What each table is sorted by, for the title of its card, so that it stays when new numbers come in. */
const sorts = new Map()
const { compare } = new Intl.Collator('en-US', { numeric: true, sensitivity: 'base' })

/**
 * A table that can be sorted by each column. Heads are [name, how to write a value, if it reads as words], and columns without a way to write them are words.
 * Rows have the plain values, null for unknown ones. Gives a function that makes the table for the card with some title.
 */
const table = (heads, rows) => (title) => {
  const classOf = ([, write, isWords]) => (write && !isWords ? 'number' : undefined)
  const body = el('tbody', {})
  const cells = heads.map((head, i) => el('th', { class: classOf(head), scope: 'col' }, el('button', { type: 'button', onclick: () => sortBy(i) }, head[0])))
  /** Numbers start with the largest, words with A. */
  const startsDown = (i) => typeof rows.find((row) => row[i] !== null)?.[i] === 'number'

  /** The first click sorts, the second turns it around, and the third goes back to how it was. */
  function sortBy(i) {
    const [name] = heads[i]
    const sort = sorts.get(title)
    if (sort?.name !== name) sorts.set(title, { name, isDown: startsDown(i) })
    else if (sort.isDown === startsDown(i)) sorts.set(title, { name, isDown: !sort.isDown })
    else sorts.delete(title)
    fill()
  }
  function fill() {
    const sort = sorts.get(title)
    const at = heads.findIndex(([name]) => name === sort?.name)
    cells.forEach((cell, i) => (i === at ? cell.setAttribute('aria-sort', sort.isDown ? 'descending' : 'ascending') : cell.removeAttribute('aria-sort')))
    const sorted = at < 0 ? rows : [...rows].sort(({ [at]: a }, { [at]: b }) => {
      // Unknown values stay at the end both ways.
      if (a === null || b === null) return (a === null) - (b === null)
      return (typeof a === 'number' ? a - b : compare(a, b)) * (sort.isDown ? -1 : 1)
    })
    body.replaceChildren(...sorted.map((row) => el('tr', {}, ...row.map((x, i) => el('td', { class: classOf(heads[i]) }, x === null ? '–' : (heads[i][1]?.(x) ?? x))))))
  }
  fill()
  return el('div', { class: 'scroll', tabindex: 0 }, el('table', {}, el('thead', {}, el('tr', {}, ...cells)), body))
}

/** A chart that can also be read as a table. */
function card(title, hint, size, chart, asTable) {
  const node = el('section', { class: `card ${size}` })
  const body = el('div', {})
  const top = el('div', { class: 'top' }, el('div', {}, el('h3', {}, title), hint ? el('p', { class: 'hint' }, hint) : null))
  node.append(top, body)
  if (!chart) {
    body.append(asTable ? asTable(title) : el('p', { class: 'note' }, asTable === null ? 'Google couldn’t answer this one.' : 'Nothing in this range.'))
    return node
  }
  let isTable = false
  const toggle = el('button', { type: 'button', class: 'quiet', 'aria-label': `Show ${title} as a table`, 'aria-pressed': 'false', onclick: () => {
    isTable = !isTable
    toggle.setAttribute('aria-pressed', isTable)
    hideTip()
    draw()
  } }, 'Table')
  top.append(toggle)
  const draw = () => body.replaceChildren(isTable ? asTable()(title) : chart())
  draw()
  return node
}

function niceTop(max) {
  const step = 10 ** Math.floor(Math.log10(Math.max(max, 4) / 4))
  const size = [1, 2, 2.5, 5, 10].map((x) => x * step).find((x) => x * 4 >= max && Number.isInteger(x)) ?? Math.ceil(max / 4)
  return size * 4
}

/** Lines over days. `series` is [name, color, values], a value for each day or null. */
function lines(dates, series, label, nameOf = dayText) {
  const wrap = el('div', { tabindex: 0, role: 'group', 'aria-label': `${label}. Use the arrow keys to read single points.` })
  const legend = series.length > 1 ? el('div', { class: 'legend' }, ...series.map(([name, color]) => el('span', {}, el('span', { class: 'key', style: `background:${color}` }), name))) : null
  const picture = svg('svg', { 'aria-hidden': 'true' })
  wrap.append(...[legend, picture].filter(Boolean))
  const top = niceTop(Math.max(1, ...series.flatMap((x) => x[2].filter((v) => v !== null))))
  let at = -1
  let place = () => {}

  function draw() {
    const width = picture.clientWidth
    if (!width) return
    const height = 240
    const left = 44
    const bottom = height - 24
    const x = (i) => left + (dates.length === 1 ? 0.5 : i / (dates.length - 1)) * (width - left - 8)
    const y = (v) => 8 + (1 - v / top) * (bottom - 8)
    const parts = []
    for (let i = 0; i <= 4; i++) {
      const value = (top / 4) * i
      parts.push(svg('line', { class: 'gridline', x1: left, x2: width, y1: y(value), y2: y(value) }), svg('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' }, short(value)))
    }
    const ticks = Math.min(dates.length, Math.max(2, Math.floor(width / 110)))
    for (let i = 0; i < ticks; i++) {
      const day = ticks === 1 ? 0 : Math.round((i / (ticks - 1)) * (dates.length - 1))
      parts.push(svg('text', { x: x(day), y: height - 4, 'text-anchor': i === 0 && ticks > 1 ? 'start' : i === ticks - 1 && ticks > 1 ? 'end' : 'middle' }, nameOf(dates[day])))
    }
    for (const [, color, values] of series) {
      let path = ''
      values.forEach((v, i) => { if (v !== null) path += `${i > 0 && values[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}` })
      if (series.length === 1) parts.push(svg('path', { d: `${path}L${x(values.length - 1)} ${bottom}L${x(0)} ${bottom}Z`, fill: color, 'fill-opacity': 0.1 }))
      parts.push(svg('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }))
    }
    const mark = svg('g', {})
    picture.replaceChildren(...parts, mark)

    place = (i) => {
      at = i
      if (i < 0) { mark.replaceChildren(); return hideTip() }
      const known = series.filter((s) => s[2][i] !== null)
      mark.replaceChildren(svg('line', { class: 'cross', x1: x(i), x2: x(i), y1: 8, y2: bottom }), ...known.map(([, color, values]) => svg('circle', { cx: x(i), cy: y(values[i]), r: 4, fill: color, stroke: 'var(--surface)', 'stroke-width': 2 })))
      const box = picture.getBoundingClientRect()
      showTip(box.left + x(i), box.top + 40, nameOf(dates[i], true), known.map(([name, color, values]) => [full(values[i]), name, color]))
    }
    picture.onpointermove = (event) => {
      const share = (event.clientX - picture.getBoundingClientRect().left - left) / (width - left - 8)
      place(Math.max(0, Math.min(dates.length - 1, Math.round(share * (dates.length - 1)))))
    }
  }

  picture.addEventListener('pointerleave', () => place(-1))
  wrap.addEventListener('blur', () => place(-1))
  wrap.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    place(Math.max(0, Math.min(dates.length - 1, at < 0 ? dates.length - 1 : at + step)))
  })
  new ResizeObserver(draw).observe(picture)
  return wrap
}

/** Bars for [name, value, what the tooltip says, what a click does, if it is picked]. */
function bars(rows, numberOf) {
  const max = Math.max(1, ...rows.map((x) => x[1]))
  return el('div', { class: 'bars' }, ...rows.map(([name, value, detail, onpick, isPicked]) => {
    const show = (event) => {
      const box = event.currentTarget.getBoundingClientRect()
      showTip(event.clientX || box.left, event.clientY || box.top, name, detail)
    }
    return el(onpick ? 'button' : 'div', { class: 'bar', ...(onpick ? { type: 'button', onclick: onpick, 'aria-pressed': String(isPicked) } : { tabindex: 0, role: 'img' }), 'aria-label': `${name}: ${detail.map(([v, n]) => `${v} ${n}`).join(', ')}`, onpointermove: show, onfocus: show, onpointerleave: hideTip, onblur: hideTip },
      el('span', { class: 'word' }, name), el('span', {}, el('span', { class: 'fill', style: `width:${(value / max) * 100}%` })), el('span', { class: 'number' }, numberOf(value)))
  }))
}

/** How servers divide into the values of one thing. */
function shareCard(title, answer, limit = 6, unknown = UNKNOWN, trait = null) {
  if (!answer) return card(title, '', '', null, null)
  const rows = answer.map(([[name], [servers]]) => ({ name: name === '(not set)' ? unknown : name, servers, value: name }))
  const servers = rows.reduce((sum, x) => sum + x.servers, 0)
  if (!rows.length) return card(title, '', '', null, '')
  const shown = rows.slice(0, limit).map((x) => [x.name, x.servers, x.value])
  const rest = rows.slice(limit).reduce((sum, x) => sum + x.servers, 0)
  if (rest) shown.push(['Other', rest])
  return card(title, trait ? 'Share of servers. Click one to filter' : 'Share of servers', '',
    () => bars(shown.map(([name, n, value]) => [name, n, [[full(n), 'servers'], [percent(n, servers), 'of all']], trait && value ? () => { hideTip(); toggle(trait, value) } : null, trait && picked[trait].has(value)]), (n) => percent(n, servers)),
    () => table([['Name'], ['Servers', full], ['Share', shareText]], rows.map((x) => [x.name, x.servers, shareOf(x.servers, servers)])))
}

function tile(label, value, detail) {
  return el('div', { class: 'tile' }, el('div', { class: 'label' }, label), el('div', { class: 'value' }, value), detail ? el('div', { class: 'delta' }, ...[detail].flat()) : null)
}

function movement(now, before, when) {
  const share = ((now - before) / before) * 100
  return [el('span', { class: share >= 0 ? 'up' : 'down' }, `${share >= 0 ? '▲' : '▼'} ${Math.abs(share).toFixed(1)}%`), ` vs ${when}`]
}

function change(values, dates) {
  const weekAgo = dates.length > 7 ? values.at(-8) : null
  return weekAgo ? movement(values.at(-1), weekAgo, 'a week earlier') : 'on the latest complete day'
}

// ---------- Page ----------

function daysBetween(first, last) {
  const dates = []
  for (let time = Date.parse(first); time <= Date.parse(last); time += 86_400_000) dates.push(new Date(time).toISOString().slice(0, 10))
  return dates
}

// ---------- Filter ----------

/** Adds or takes away a value to filter by. */
function toggle(trait, value) {
  if (!picked[trait].delete(value)) picked[trait].add(value)
  void load()
}

/** The range and the filter, as they are in the address and in questions to the server. */
function choice() {
  const query = new URLSearchParams()
  if (days) query.set('days', days)
  for (const [trait, values] of Object.entries(picked)) for (const value of values) query.append(trait, value)
  return query
}

/** True while the page is drawn again, which takes the search out of it for a moment. */
let isMoving = false

/** The box to search for something to filter by. It is made once, so that typing goes on while new numbers come in. */
const search = (() => {
  const input = el('input', { type: 'text', role: 'combobox', placeholder: 'Filter by version, branch, edition or platform', 'aria-label': 'Filter by Carbon version, Git branch, edition, Rust version or platform', 'aria-expanded': 'false', 'aria-controls': 'options', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false' })
  const list = el('div', { id: 'options', role: 'listbox', 'aria-label': 'Filters', 'aria-multiselectable': 'true', hidden: true })
  const node = el('div', { class: 'search' }, input, list)
  let options = []
  let at = -1

  function close() {
    list.hidden = true
    at = -1
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
  }
  function mark(i) {
    at = i
    options.forEach((x, n) => x.node.classList.toggle('at', n === i))
    if (i < 0) return input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-activedescendant', options[i].node.id)
    options[i].node.scrollIntoView({ block: 'nearest' })
  }
  function open() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    options = []
    const groups = Object.entries(TRAITS).flatMap(([trait, title]) => {
      const values = [...seen[trait]].filter((x) => words.every((word) => `${title} ${nameOf(x)}`.toLowerCase().includes(word)))
      if (!values.length) return []
      // Without a search, long lists would hide the kinds below them.
      const shown = values.slice(0, words.length ? 50 : 6)
      return [el('div', { role: 'group', 'aria-label': title }, el('div', { class: 'kind' }, shown.length < values.length ? `${title} (${values.length}, type to find more)` : title), ...shown.map((value) => {
        const option = { trait, value, node: el('div', { id: `option-${options.length}`, role: 'option', class: 'option', 'aria-selected': String(picked[trait].has(value)), onclick: () => pick(option) }, nameOf(value)) }
        options.push(option)
        return option.node
      }))]
    })
    list.replaceChildren(...(groups.length ? groups : [el('div', { class: 'kind' }, 'Nothing matches.')]))
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
    mark(words.length && options.length ? 0 : -1)
  }
  function pick({ trait, value }) {
    input.value = ''
    close()
    toggle(trait, value)
  }

  // Keeps the box focused while something in the list is clicked.
  list.addEventListener('pointerdown', (event) => event.preventDefault())
  list.addEventListener('mousedown', (event) => event.preventDefault())
  input.addEventListener('input', open)
  input.addEventListener('click', open)
  input.addEventListener('blur', () => { if (!isMoving) close() })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (list.hidden) return open()
      if (options.length) mark(event.key === 'ArrowDown' ? (at + 1) % options.length : (at <= 0 ? options.length : at) - 1)
    } else if (event.key === 'Enter' && !list.hidden && options[at]) {
      event.preventDefault()
      pick(options[at])
    } else if (event.key === 'Escape') close()
  })
  return { node, input }
})()

/** The ranges, the search and what is picked. Stays usable when the numbers couldn't be loaded. */
function controls() {
  const chips = Object.entries(picked).flatMap(([trait, values]) => [...values].map((value) => el('button', { type: 'button', class: 'chip', 'aria-label': `Remove the filter ${TRAITS[trait]} ${nameOf(value)}`, onclick: () => toggle(trait, value) }, el('span', {}, TRAITS[trait]), ` ${nameOf(value)} ×`)))
  if (chips.length > 1) chips.push(el('button', { type: 'button', class: 'quiet', onclick: () => { for (const values of Object.values(picked)) values.clear(); void load() } }, 'Clear all'))
  const filters = el('div', { class: 'filters' },
    el('div', { class: 'ranges', role: 'group', 'aria-label': 'Range' }, ...RANGES.map(([value, name]) => el('button', { type: 'button', 'aria-pressed': String(value === days), onclick: () => { days = value; void load() } }, name))), search.node)
  return { filters, chips: chips.length ? el('div', { class: 'filters chips' }, ...chips) : null }
}

/** Puts something new on the page, below the controls, without taking the search away from someone who is typing. */
function show(contentOf) {
  // Making the controls already moves the search, which takes the focus from it.
  const isTyping = document.activeElement === search.input
  const list = search.node.lastChild
  const { scrollTop } = list
  isMoving = true
  const { filters, chips } = controls()
  main.replaceChildren(...[filters, chips, ...contentOf(filters)].filter(Boolean))
  if (isTyping) {
    search.input.focus({ preventScroll: true })
    list.scrollTop = scrollTop
  }
  isMoving = false
}

function draw(stats) {
  for (const trait of Object.keys(TRAITS)) for (const [[value]] of stats.answers[trait] ?? []) seen[trait].add(value)
  show((filters) => [...(stats.problems.length ? [el('p', { class: 'problem', role: 'alert' }, `Some numbers are missing. Google says: ${stats.problems.join(' ')}`)] : []), ...(stats.days ? range(stats, filters) : now(stats, filters))])
}

const only = (answer, i = 0) => answer?.[0]?.[1][i] ?? 0
const timesOf = (answer, event) => (answer ?? []).filter((x) => x[0][0] === event).reduce((sum, x) => sum + x[1][0], 0)
const rows = (answer, heads, line) => answer && (answer.length ? table(heads, answer.map(([names, values]) => line(names, values))) : '')

/** Which plugins cause trouble, and when that was. */
const pluginTrouble = (answers, when = '') => [
  card('Plugins that failed', 'They didn’t compile, or crashed while loading' + when, 'full', null,
    rows(answers.failed, [['Plugin'], ['Stage'], ['Error'], ['Servers', full], ['Times', full]], ([plugin, stage, code, error], [n, times]) => [nameOf(plugin), stage, error && error !== '(not set)' ? `${code}: ${error}` : code, n, times])),
  card('Slow hooks', 'Calls over 100 ms, by total time' + when, 'full', null,
    rows(answers.slow, [['Hook'], ['Plugin'], ['Average', duration], ['Calls', full], ['Total', duration], ['Servers', full]], ([hook, plugin], [total, calls, n]) => [nameOf(hook), nameOf(plugin), total / Math.max(1, calls), calls, total, n])),
]

/** What happened today, next to all of yesterday. */
function todayCard({ serversToday, serversYesterday, eventsToday, eventsYesterday }) {
  const line = (name, today, yesterday, valueOf) => [name, today ? valueOf(today) : null, yesterday ? valueOf(yesterday) : null]
  const event = (name, id) => line(name, eventsToday, eventsYesterday, (x) => timesOf(x, id))
  return card('Today and yesterday', 'Today is still running, and Google needs a few hours to fill in the latest', 'half', null, serversToday || serversYesterday || eventsToday || eventsYesterday
    ? table([['What'], ['Today so far', full], ['Yesterday', full]], [
      line('Servers', serversToday, serversYesterday, (x) => only(x)),
      line('New servers', serversToday, serversYesterday, (x) => only(x, 1)),
      event('Servers started', 'on_server_startup'),
      event('Unclean shutdowns', 'unclean_shutdown'),
      event('Plugins that failed', 'plugin_failed'),
      event('Carbon compiler errors', 'plugin_native_compile_fail'),
      event('Slow hooks', 'slow_hook')])
    : null)
}

/** How much servers send each minute. Google leaves out minutes without anything. */
function activityCard(answer) {
  const counts = new Map((answer ?? []).map(([[minute], [times]]) => [Number(minute), times]))
  const minutes = Array.from({ length: 30 }, (_, i) => 29 - i)
  const nameOfMinute = (x) => (x ? `${x} min ago` : 'Now')
  const values = minutes.map((x) => counts.get(x) ?? 0)
  return card('Activity', 'Events that servers sent each minute. Each sends at least one every 5 minutes', 'half',
    counts.size ? () => lines(minutes, [['events', 'var(--ember)', values]], 'Events each minute', nameOfMinute) : null,
    counts.size ? () => table([['Minute', nameOfMinute, true], ['Events', full]], minutes.map((x, i) => [x, values[i]]).reverse()) : answer && '')
}

const hoursCard = (hours, answer, size) => card('Servers each hour', 'Yesterday and today. Google needs a few hours to fill in the latest', size,
  hours.length > 1 ? () => lines(hours.map((x) => x[0][0]), [['servers', 'var(--ember)', hours.map((x) => x[1][0])]], 'Servers each hour', hourText) : null,
  hours.length > 1 ? () => table([['Hour', (x) => hourText(x, true), true], ['Servers', full]], hours.map((x) => [x[0][0], x[1][0]]).reverse()) : answer && '')

/** The last minutes. */
function now({ at, answers }, filters) {
  filters.append(el('p', {}, `As of ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, refreshed every minute.`))
  const isNarrow = isFiltered()
  const online = only(answers.online)
  const before = only(answers.before)
  // Google can't narrow down the events of the last minutes.
  const events = isNarrow ? answers.eventsToday : answers.events
  const when = isNarrow ? 'today so far' : 'last 30 minutes'
  const times = (event) => (events ? full(timesOf(events, event)) : '–')
  const per = (version, event) => (answers.trouble ?? []).find((x) => x[0][0] === event && x[0][1] === version)?.[1][0] ?? 0
  const versions = (answers.version ?? []).map(([[version], [servers]]) => [version, servers])
  const hours = answers.hours ?? []

  return [
    el('div', { class: 'tiles' },
      tile('Servers online', answers.online ? full(online) : '–', before ? movement(online, before, '20 minutes ago') : 'in the last 10 minutes'),
      tile('Servers started', times('on_server_startup'), when),
      tile('Unclean shutdowns', times('unclean_shutdown'), `found at the next start, ${when}`),
      tile('Plugins that failed', times('plugin_failed'), when),
      tile('Carbon compiler errors', times('plugin_native_compile_fail'), when)),
    el('div', { class: 'grid' },
      isNarrow ? hoursCard(hours, answers.hours, 'half') : activityCard(answers.minutes),
      todayCard(answers),
      card('Trouble by Carbon version', 'Versions online now, with what happened yesterday and today. Google needs a few hours to fill in the latest', 'full', null, answers.version && answers.trouble
        ? versions.length ? table([['Carbon version'], ['Online', full], ['Started', full], ['Unclean shutdowns', full], ['Of all starts', shareText], ['Failed plugins', full], ['Compiler errors', full], ['Slow hooks', full]],
          versions.map(([version, servers]) => [nameOf(version), servers, per(version, 'on_server_startup'), per(version, 'unclean_shutdown'), shareOf(per(version, 'unclean_shutdown'), per(version, 'on_server_startup')), ...['plugin_failed', 'plugin_native_compile_fail', 'slow_hook'].map((x) => per(version, x))])) : ''
        : null),
      ...pluginTrouble(answers, '. Yesterday and today'),
      ...(isNarrow ? [] : [hoursCard(hours, answers.hours, 'full')]),
      ...shares(answers)),
  ]
}

/** Complete days. */
function range({ answers }, filters) {
  const trend = answers.trend ?? []
  if (!trend.length) return [el('p', { class: 'note' }, isFiltered() ? 'No servers match this filter on a complete day in this range.' : 'Google has no complete day in this range yet.')]
  const dates = daysBetween(dayOf(trend[0][0][0]), dayOf(trend.at(-1)[0][0]))
  const byDay = new Map(trend.map((x) => [dayOf(x[0][0]), x[1]]))
  const servers = dates.map((day) => byDay.get(day)?.[0] ?? null)
  const fresh = dates.map((day) => byDay.get(day)?.[1] ?? null)
  const top = (answers.version ?? []).slice(0, 4).map((x) => x[0][0])
  const versionLines = top.map((version, i) => {
    const counts = new Map((answers.versions ?? []).filter((x) => x[0][1] === version).map((x) => [dayOf(x[0][0]), x[1][0]]))
    return [nameOf(version), SERIES[i], dates.map((day) => counts.get(day) ?? null)]
  })
  const [plugins = 0, memory = 0, startup = 0] = answers.average?.[0]?.[1] ?? []
  const events = (answers.events ?? []).filter((x) => FEATURES[x[0][0]])
  const types = answers.types ?? []
  const allPlugins = types.reduce((sum, x) => sum + x[1][0], 0)
  const starts = new Map((answers.starts ?? []).map((x) => [x[0][0], x[1][0]]))

  filters.append(el('p', {}, `Up to ${dayText(dates.at(-1), true)}. The latest day can still grow a little.`))
  return [
    el('div', { class: 'tiles' },
      tile('Servers in a day', full(servers.at(-1)), change(servers, dates)),
      tile('Servers', full(only(answers.total)), 'in this range'),
      tile('New servers', full(only(answers.total, 1)), 'in this range'),
      tile('Plugins', full(plugins), 'on average'),
      tile('Plugin memory', kilobytes(memory), 'on average, at startup'),
      tile('Time to start', duration(startup * 1000), 'on average')),
    el('div', { class: 'grid' },
      card('Servers', 'Different servers each day', 'half',
        () => lines(dates, [['servers', 'var(--ember)', servers]], 'Servers each day'),
        () => table([['Day', longDay, true], ['Servers', full], ['New', full]], dates.map((day, i) => [day, servers[i], fresh[i]]).reverse())),
      card('Carbon versions over time', 'Servers on each of the four most used versions', 'half',
        versionLines.length ? () => lines(dates, versionLines, 'Servers on each version') : null,
        versionLines.length ? () => table([['Day', longDay, true], ...versionLines.map(([name]) => [name, full])], dates.map((day, i) => [day, ...versionLines.map((x) => x[2][i])]).reverse()) : answers.version && ''),
      ...shares(answers),
      shareCard('Plugins on a server', answers.size && [...answers.size].sort((a, b) => SIZES.indexOf(a[0][0]) - SIZES.indexOf(b[0][0])), 8),
      card('Unclean shutdowns', 'The server crashed or was killed. By the version that went down', 'half', null,
        rows(answers.crashes, [['Carbon version'], ['Times', full], ['Servers', full], ['Of all starts', shareText]], ([version], [times, n]) => [nameOf(version), times, n, shareOf(times, starts.get(version))])),
      card('Carbon compiler errors', 'Errors of Carbon itself, not of plugins', 'half', null,
        rows(answers.errors, [['Error'], ['Place'], ['Servers', full], ['Times', full]], ([error, place], [n, times]) => [nameOf(error), nameOf(place), n, times])),
      ...pluginTrouble(answers),
      card('Features used', 'How often, in this range', 'half',
        events.length ? () => bars(events.map(([[name], [times, n]]) => [FEATURES[name], times, [[full(times), 'times'], [full(n), 'servers']]]), short) : null,
        events.length ? () => table([['Feature'], ['Times', full], ['Servers', full]], events.map(([[name], [times, n]]) => [FEATURES[name], times, n])) : answers.events && ''),
      card('Plugins by base class', 'Plugins loaded at startup, on the latest day', 'half',
        types.length ? () => bars(types.map(([[name], [count, n]]) => [nameOf(name), count, [[full(count), 'plugins'], [percent(count, allPlugins), 'of all'], [full(n), 'servers']]]), short) : null,
        types.length ? () => table([['Base class'], ['Plugins', full], ['Servers', full]], types.map(([[name], [count, n]]) => [nameOf(name), count, n])) : answers.types && '')),
  ]
}

const shares = (answers) => [
  shareCard(TRAITS.version, answers.version, 6, UNKNOWN, 'version'),
  shareCard(TRAITS.rust, answers.rust, 6, UNKNOWN, 'rust'),
  shareCard(TRAITS.channel, answers.channel, 6, UNKNOWN, 'channel'),
  shareCard(TRAITS.edition, answers.edition, 6, UNKNOWN, 'edition'),
  shareCard(TRAITS.platform, answers.platform, 6, UNKNOWN, 'platform'),
  shareCard('Country', answers.country, 6, 'Unknown'),
]

/** Fetches what can be picked, so that values that aren't in the numbers on the page can be found too. */
async function loadValues() {
  const response = await fetch('/api/values').catch(() => null)
  if (!response?.ok) return
  for (const [trait, values] of Object.entries(await response.json())) seen[trait] = new Set([...values, ...seen[trait]])
}

let asked = 0
async function load() {
  const mine = ++asked
  const query = choice()
  history.replaceState(null, '', query.size ? `/?${query}` : '/')
  main.classList.add('busy')
  try {
    const response = await fetch(`/api/stats?${query}`)
    if (response.status === 401 || response.status === 403) return location.reload()
    const stats = response.ok || response.status === 502 ? await response.json() : null
    if (!response.ok) throw new Error(stats?.problems.join(' ') ?? `The server answered with an error (${response.status}).`)
    if (mine !== asked) return
    loadedAt = Date.now()
    draw(stats)
  } catch (error) {
    if (mine !== asked) return
    show(() => [el('p', { class: 'note' }, `The numbers couldn’t be loaded. ${error instanceof TypeError ? 'Check your connection.' : error.message}`), el('button', { type: 'button', class: 'quiet', onclick: load }, 'Try again')])
  } finally {
    if (mine === asked) main.classList.remove('busy')
  }
}

function drawDoor({ person, hasGoogle }) {
  const problem = PROBLEMS[new URLSearchParams(location.search).get('problem')]
  history.replaceState(null, '', '/')
  main.replaceChildren(person
    ? el('div', { class: 'door' }, el('h2', {}, 'You aren’t on the list yet'), el('p', {}, 'Ask someone who runs this page to add you to DEVELOPERS:'), el('code', {}, person.id))
    : el('div', { class: 'door' }, el('h2', {}, 'For Carbon’s developers'), el('p', {}, 'Sign in to see how Carbon is used.'), problem ? el('p', { class: 'problem', role: 'alert' }, problem) : null,
        el('a', { class: 'button main', href: '/auth/steam' }, 'Sign in with Steam'), hasGoogle ? el('a', { class: 'button', href: '/auth/google' }, 'Sign in with Google') : null))
}

function refresh() {
  if (loadedAt && days === 0 && !document.hidden && Date.now() - loadedAt >= REFRESH) void load()
}
setInterval(refresh, 30_000)
document.addEventListener('visibilitychange', refresh)

document.getElementById('sign-out').addEventListener('click', async () => {
  await fetch('/auth/sign-out', { method: 'POST' })
  location.reload()
})

try {
  const me = await (await fetch('/api/me')).json()
  if (me.person) {
    document.getElementById('name').textContent = me.person.name
    document.getElementById('who').hidden = false
  }
  if (me.isAllowed) {
    await load()
    await loadValues()
  } else drawDoor(me)
} catch {
  main.replaceChildren(el('p', { class: 'note' }, 'The page couldn’t reach its server. Reload to try again.'))
}
