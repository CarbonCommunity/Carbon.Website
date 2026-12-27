/** Answers like Google Analytics, with made-up numbers. Set FAKE_GOOGLE=http://127.0.0.1:8797 in .dev.vars to use it. */
import { createServer } from 'node:http'

const VALUES = {
  'customUser:version': [['3.0.3.0', 0.46], ['3.0.2.0', 0.27], ['(not set)', 0.18], ['3.0.1.0', 0.09]],
  'customUser:rust': [['2638.291.1', 0.79], ['(not set)', 0.18], ['2637.290.1', 0.03]],
  'customUser:channel': [['production', 0.71], ['(not set)', 0.18], ['main', 0.08], ['staging', 0.03]],
  'customUser:edition': [['carbon', 0.68], ['(not set)', 0.18], ['minimal', 0.12], ['vanilla', 0.02]],
  'customUser:platform': [['windows', 0.61], ['linux', 0.39]],
  'customUser:plugin_range': [['11-25', 0.31], ['26-50', 0.27], ['(not set)', 0.18], ['1-10', 0.14], ['51-100', 0.07], ['0', 0.02], ['Over 100', 0.01]],
  country: [['United States', 0.31], ['Germany', 0.19], ['Russia', 0.12], ['France', 0.08], ['United Kingdom', 0.07], ['Poland', 0.05], ['Canada', 0.05], ['Brazil', 0.04], ['Australia', 0.03], ['Netherlands', 0.03], ['(not set)', 0.03]],
}
const EVENTS = [['user_engagement', 11200], ['slow_hook', 96], ['on_server_startup', 71], ['plugin_failed', 38], ['unclean_shutdown', 12], ['webcontrolpanel_clientconnect', 9], ['webcontrolpanel_serverconnect', 5], ['plugin_native_compile_fail', 3], ['profiler_started', 2]]
const LONG = {
  slow_hook: [[['OnServerInitialized', 'ImageLibrary'], [912000, 1840, 402]], [['OnEntitySpawned', 'BetterLoot'], [388000, 2210, 188]], [['OnTick', 'ZoneManager'], [92000, 610, 41]]],
  plugin_failed: [[['TruePVE', 'compile', 'CS1061', "'BasePlayer' does not contain a definition for 'ThisIsGone'"], [212, 640]], [['Kits', 'compile', 'CS0246', "The type or namespace name 'Newtonsoft' could not be found"], [57, 91]], [['CopyPaste', 'constructor', 'NullReferenceException', '(not set)'], [4, 9]]],
  plugin_native_compile_fail: [[['Collection was modified; enumeration operation may not execute.', 'at Carbon.Jobs.ScriptCompilationThread.ThreadFunction () in ScriptCompilationThread.cs:612'], [6, 11]]],
  unclean_shutdown: [[['3.0.2.0'], [310, 204]], [['3.0.3.0'], [188, 141]]],
  batch_plugin_types: [[['RustPlugin'], [41200, 1720]], [['CarbonPlugin'], [6300, 940]], [['CovalencePlugin'], [2900, 610]]],
}
const stamp = (time, length) => new Date(time).toISOString().replace(/[-T]/g, '').slice(0, length)
const wave = (i) => 1850 + Math.round(120 * Math.sin(i / 3.8) + 40 * Math.sin(i * 2.1))

function answer(question, isLive) {
  const names = question.dimensions.map((x) => x.name)
  const metrics = question.metrics.map((x) => x.name)
  const filters = [question.dimensionFilter?.andGroup?.expressions ?? question.dimensionFilter ?? []].flat().map((x) => x.filter)
  const event = filters.find((x) => x.stringFilter)?.stringFilter.value
  const picked = filters.filter((x) => x.inListFilter)
  if (picked.length) {
    const share = picked.reduce((all, x) => all * VALUES[x.fieldName].reduce((sum, [name, n]) => sum + (x.inListFilter.values.includes(name) ? n : 0), 0), 1)
    const isPicked = ([values]) => picked.every((x) => !names.includes(x.fieldName) || x.inListFilter.values.includes(values[names.indexOf(x.fieldName)]))
    const isAverage = metrics[0].startsWith('average')
    const isSplit = names.some((name) => picked.some((x) => x.fieldName === name))
    return answer({ ...question, dimensionFilter: event && { filter: { stringFilter: { value: event } } } }, isLive).filter(isPicked).map(([values, counts]) => [values, isAverage || isSplit ? counts : counts.map((n) => Math.round(n * share))])
  }
  if (LONG[event]) return LONG[event]
  if (event === 'on_server_initialized') return [[[], [31.4, 48200, 212]]]
  const part = question.dateRanges?.[0].startDate === 'today' ? 0.4 : 1
  const ago = Number(/^(\d+)days/.exec(question.dateRanges?.[0].startDate ?? '')?.[1] ?? 1)
  if (!names.length) return [[[], isLive ? [question.minuteRanges[0].startMinutesAgo === 9 ? 1885 : 1862] : [2300 + ago * 14, ago * 31].map((n) => Math.round(n * part))]]
  if (names[0] === 'minutesAgo') return Array.from({ length: 30 }, (_, i) => [[String(i).padStart(2, '0')], [Math.round(wave(i) / 5)]])
  if (names[0] === 'dateHour') return Array.from({ length: 40 }, (_, i) => [[stamp(Date.now() - (43 - i) * 3_600_000, 10)], [wave(i)]])
  if (names[0] === 'date') {
    const days = Array.from({ length: ago }, (_, i) => [stamp(Date.now() - (ago - i) * 86_400_000, 8), 2300 + Math.round(wave(i) / 10) + i])
    return names.length === 1 ? days.map(([day, n]) => [[day], [n, 20 + (n % 17)]]) : days.flatMap(([day, n], i) => VALUES[names[1]].map(([name, share], v) => [[day, name], [Math.round(n * share * (v === 0 ? (i + 1) / ago : 1))]]))
  }
  if (names[0] === 'eventName') return names.length === 1 ? EVENTS.map(([name, n]) => [[name], isLive ? [n] : [Math.round(n * 40 * part), n * 9]]) : EVENTS.flatMap(([name, n]) => VALUES[names[1]].map(([value, share]) => [[name, value], [Math.round(n * share)]]))
  return (VALUES[names[0]] ?? []).map(([name, share]) => [[name], metrics.map(() => Math.round(1885 * share))])
}

createServer((request, response) => {
  let body = ''
  request.on('data', (x) => (body += x))
  request.on('end', () => {
    const question = JSON.parse(body)
    const isLive = request.url.endsWith(':runRealtimeReport')
    if (isLive && (question.dimensions.some((x) => x.name.startsWith('customUser:')) || JSON.stringify(question.dimensionFilter ?? '').includes('customUser:')) && question.metrics.some((x) => x.name !== 'activeUsers')) {
      return response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'Selected dimensions and metrics cannot be queried together.' } }))
    }
    const rows = answer(question, isLive).map(([names, values]) => ({ dimensionValues: names.map((value) => ({ value })), metricValues: values.map((x) => ({ value: String(x) })) }))
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ rows }))
  })
}).listen(8797, '127.0.0.1', () => console.log('Made-up Google Analytics on http://127.0.0.1:8797'))
