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
let days = 0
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
const dayText = (day, long) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(long && { year: 'numeric' }) })
const kilobytes = (n) => (n < 1024 ? `${full(n)} KB` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} MB` : `${(n / 1024 ** 2).toFixed(1)} GB`)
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

function table(heads, rows) {
  const isNumber = (i) => heads[i][1]
  return el('div', { class: 'scroll', tabindex: 0 }, el('table', {},
    el('thead', {}, el('tr', {}, ...heads.map(([name], i) => el('th', { class: isNumber(i) ? 'number' : undefined }, name)))),
    el('tbody', {}, ...rows.map((row) => el('tr', {}, ...row.map((x, i) => el('td', { class: isNumber(i) ? 'number' : undefined }, x)))))))
}

/** A chart that can also be read as a table. */
function card(title, hint, size, chart, asTable) {
  const node = el('section', { class: `card ${size}` })
  const body = el('div', {})
  const top = el('div', { class: 'top' }, el('div', {}, el('h3', {}, title), hint ? el('p', { class: 'hint' }, hint) : null))
  node.append(top, body)
  if (!chart) {
    body.append(asTable || el('p', { class: 'note' }, asTable === null ? 'Google couldn’t answer this one.' : 'Nothing in this range.'))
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
  const draw = () => body.replaceChildren(isTable ? asTable() : chart())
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

/** Bars for [name, value, what the tooltip says]. */
function bars(rows, numberOf) {
  const max = Math.max(1, ...rows.map((x) => x[1]))
  return el('div', { class: 'bars' }, ...rows.map(([name, value, detail]) => {
    const show = (event) => {
      const box = event.currentTarget.getBoundingClientRect()
      showTip(event.clientX || box.left, event.clientY || box.top, name, detail)
    }
    return el('div', { class: 'bar', tabindex: 0, role: 'img', 'aria-label': `${name}: ${detail.map(([v, n]) => `${v} ${n}`).join(', ')}`, onpointermove: show, onfocus: show, onpointerleave: hideTip, onblur: hideTip },
      el('span', { class: 'word' }, name), el('span', {}, el('div', { class: 'fill', style: `width:${(value / max) * 100}%` })), el('span', { class: 'number' }, numberOf(value)))
  }))
}

/** How servers divide into the values of one thing. */
function shareCard(title, answer, limit = 6, unknown = UNKNOWN) {
  if (!answer) return card(title, '', '', null, null)
  const rows = answer.map(([[name], [servers]]) => ({ name: name === '(not set)' ? unknown : name, servers }))
  const servers = rows.reduce((sum, x) => sum + x.servers, 0)
  if (!rows.length) return card(title, '', '', null, '')
  const shown = rows.slice(0, limit).map((x) => [x.name, x.servers])
  const rest = rows.slice(limit).reduce((sum, x) => sum + x.servers, 0)
  if (rest) shown.push(['Other', rest])
  return card(title, 'Share of servers', '',
    () => bars(shown.map(([name, n]) => [name, n, [[full(n), 'servers'], [percent(n, servers), 'of all']]]), (n) => percent(n, servers)),
    () => table([['Name'], ['Servers', true], ['Share', true]], rows.map((x) => [x.name, full(x.servers), percent(x.servers, servers)])))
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

function draw(stats) {
  const filters = el('div', { class: 'filters' },
    el('div', { class: 'ranges', role: 'group', 'aria-label': 'Range' }, ...RANGES.map(([value, name]) => el('button', { type: 'button', 'aria-pressed': String(value === days), onclick: () => { days = value; void load() } }, name))))
  main.replaceChildren(filters, ...(stats.problems.length ? [el('p', { class: 'problem', role: 'alert' }, `Some numbers are missing. Google says: ${stats.problems.join(' ')}`)] : []), ...(stats.days ? range(stats, filters) : now(stats, filters)))
}

const only = (answer, i = 0) => answer?.[0]?.[1][i] ?? 0
const timesOf = (answer, event) => (answer ?? []).filter((x) => x[0][0] === event).reduce((sum, x) => sum + x[1][0], 0)
const rows = (answer, heads, line) => answer && (answer.length ? table(heads, answer.map(([names, values]) => line(names, values))) : '')

/** Which plugins cause trouble, and when that was. */
const pluginTrouble = (answers, when = '') => [
  card('Plugins that failed', 'They didn’t compile, or crashed while loading' + when, 'full', null,
    rows(answers.failed, [['Plugin'], ['Stage'], ['Error'], ['Servers', true], ['Times', true]], ([plugin, stage, code, error], [n, times]) => [nameOf(plugin), stage, error && error !== '(not set)' ? `${code}: ${error}` : code, full(n), full(times)])),
  card('Slow hooks', 'Calls over 100 ms, by total time' + when, 'full', null,
    rows(answers.slow, [['Hook'], ['Plugin'], ['Average', true], ['Calls', true], ['Total', true], ['Servers', true]], ([hook, plugin], [total, calls, n]) => [nameOf(hook), nameOf(plugin), duration(total / Math.max(1, calls)), full(calls), duration(total), full(n)])),
]

/** What happened today, next to all of yesterday. */
function todayCard({ serversToday, serversYesterday, eventsToday, eventsYesterday }) {
  const line = (name, today, yesterday, valueOf) => [name, today ? full(valueOf(today)) : '–', yesterday ? full(valueOf(yesterday)) : '–']
  const event = (name, id) => line(name, eventsToday, eventsYesterday, (x) => timesOf(x, id))
  return card('Today and yesterday', 'Today is still running, and Google needs a few hours to fill in the latest', 'half', null, serversToday || serversYesterday || eventsToday || eventsYesterday
    ? table([[''], ['Today so far', true], ['Yesterday', true]], [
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
    counts.size ? () => table([['Minute'], ['Events', true]], minutes.map((x, i) => [nameOfMinute(x), full(values[i])]).reverse()) : answer && '')
}

/** The last minutes. */
function now({ at, answers }, filters) {
  filters.append(el('p', {}, `As of ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, refreshed every minute.`))
  const online = only(answers.online)
  const before = only(answers.before)
  const times = (event) => (answers.events ? full(timesOf(answers.events, event)) : '–')
  const per = (version, event) => (answers.trouble ?? []).find((x) => x[0][0] === event && x[0][1] === version)?.[1][0] ?? 0
  const versions = (answers.version ?? []).map(([[version], [servers]]) => [version, servers])
  const hours = answers.hours ?? []

  return [
    el('div', { class: 'tiles' },
      tile('Servers online', answers.online ? full(online) : '–', before ? movement(online, before, '20 minutes ago') : 'in the last 10 minutes'),
      tile('Servers started', times('on_server_startup'), 'last 30 minutes'),
      tile('Unclean shutdowns', times('unclean_shutdown'), 'found at the next start, last 30 minutes'),
      tile('Plugins that failed', times('plugin_failed'), 'last 30 minutes'),
      tile('Carbon compiler errors', times('plugin_native_compile_fail'), 'last 30 minutes')),
    el('div', { class: 'grid' },
      activityCard(answers.minutes),
      todayCard(answers),
      card('Trouble by Carbon version', 'Versions online now, with what happened yesterday and today. Google needs a few hours to fill in the latest', 'full', null, answers.version && answers.trouble
        ? versions.length ? table([['Carbon version'], ['Online', true], ['Started', true], ['Unclean shutdowns', true], ['Of all starts', true], ['Failed plugins', true], ['Compiler errors', true], ['Slow hooks', true]],
          versions.map(([version, servers]) => [nameOf(version), full(servers), full(per(version, 'on_server_startup')), full(per(version, 'unclean_shutdown')), per(version, 'on_server_startup') ? percent(per(version, 'unclean_shutdown'), per(version, 'on_server_startup')) : '–', ...['plugin_failed', 'plugin_native_compile_fail', 'slow_hook'].map((x) => full(per(version, x)))])) : ''
        : null),
      ...pluginTrouble(answers, '. Yesterday and today'),
      card('Servers each hour', 'Yesterday and today. Google needs a few hours to fill in the latest', 'full',
        hours.length > 1 ? () => lines(hours.map((x) => x[0][0]), [['servers', 'var(--ember)', hours.map((x) => x[1][0])]], 'Servers each hour', hourText) : null,
        hours.length > 1 ? () => table([['Hour'], ['Servers', true]], hours.map((x) => [hourText(x[0][0], true), full(x[1][0])]).reverse()) : answers.hours && ''),
      ...shares(answers)),
  ]
}

/** Complete days. */
function range({ answers }, filters) {
  const trend = answers.trend ?? []
  if (!trend.length) return [el('p', { class: 'note' }, 'Google has no complete day in this range yet.')]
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
        () => table([['Day'], ['Servers', true], ['New', true]], dates.map((day, i) => [dayText(day, true), servers[i] === null ? '–' : full(servers[i]), fresh[i] === null ? '–' : full(fresh[i])]).reverse())),
      card('Carbon versions over time', 'Servers on each of the four most used versions', 'half',
        versionLines.length ? () => lines(dates, versionLines, 'Servers on each version') : null,
        versionLines.length ? () => table([['Day'], ...versionLines.map(([name]) => [name, true])], dates.map((day, i) => [dayText(day, true), ...versionLines.map((x) => (x[2][i] === null ? '–' : full(x[2][i])))]).reverse()) : answers.version && ''),
      ...shares(answers),
      shareCard('Plugins on a server', answers.size && [...answers.size].sort((a, b) => SIZES.indexOf(a[0][0]) - SIZES.indexOf(b[0][0])), 8),
      card('Unclean shutdowns', 'The server crashed or was killed. By the version that went down', 'half', null,
        rows(answers.crashes, [['Carbon version'], ['Times', true], ['Servers', true], ['Of all starts', true]], ([version], [times, n]) => [nameOf(version), full(times), full(n), starts.get(version) ? percent(times, starts.get(version)) : '–'])),
      card('Carbon compiler errors', 'Errors of Carbon itself, not of plugins', 'half', null,
        rows(answers.errors, [['Error'], ['Place'], ['Servers', true], ['Times', true]], ([error, place], [n, times]) => [nameOf(error), nameOf(place), full(n), full(times)])),
      ...pluginTrouble(answers),
      card('Features used', 'How often, in this range', 'half',
        events.length ? () => bars(events.map(([[name], [times, n]]) => [FEATURES[name], times, [[full(times), 'times'], [full(n), 'servers']]]), short) : null,
        events.length ? () => table([['Feature'], ['Times', true], ['Servers', true]], events.map(([[name], [times, n]]) => [FEATURES[name], full(times), full(n)])) : answers.events && ''),
      card('Plugins by base class', 'Plugins loaded at startup, on the latest day', 'half',
        types.length ? () => bars(types.map(([[name], [count, n]]) => [nameOf(name), count, [[full(count), 'plugins'], [percent(count, allPlugins), 'of all'], [full(n), 'servers']]]), short) : null,
        types.length ? () => table([['Base class'], ['Plugins', true], ['Servers', true]], types.map(([[name], [count, n]]) => [nameOf(name), full(count), full(n)])) : answers.types && '')),
  ]
}

const shares = (answers) => [
  shareCard('Carbon version', answers.version),
  shareCard('Rust version', answers.rust),
  shareCard('Git branch', answers.channel),
  shareCard('Edition', answers.edition),
  shareCard('Platform', answers.platform),
  shareCard('Country', answers.country, 6, 'Unknown'),
]

let asked = 0
async function load() {
  const mine = ++asked
  main.classList.add('busy')
  try {
    const response = await fetch(`/api/stats?days=${days}`)
    if (response.status === 401 || response.status === 403) return location.reload()
    const stats = response.ok || response.status === 502 ? await response.json() : null
    if (!response.ok) throw new Error(stats?.problems.join(' ') ?? `The server answered with an error (${response.status}).`)
    if (mine !== asked) return
    loadedAt = Date.now()
    draw(stats)
  } catch (error) {
    if (mine !== asked) return
    main.replaceChildren(el('p', { class: 'note' }, `The numbers couldn’t be loaded. ${error instanceof TypeError ? 'Check your connection.' : error.message}`), el('button', { type: 'button', class: 'quiet', onclick: load }, 'Try again'))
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
  if (me.isAllowed) await load()
  else drawDoor(me)
} catch {
  main.replaceChildren(el('p', { class: 'note' }, 'The page couldn’t reach its server. Reload to try again.'))
}
