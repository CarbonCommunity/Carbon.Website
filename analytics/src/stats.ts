import type { Env } from './env.ts'
import { ask, type Question, type Row } from './google.ts'

const RANGES = [7, 30, 90, 365]
/** How long answers are shown before Google is asked again (ms). */
const LIVE_LASTS = 55_000
const RANGE_LASTS = 30 * 60_000
/** Google takes hours to work through the events of a day, so asking for these every minute would only use up its quota. */
const TODAY_LASTS = 10 * 60_000
/** Google allows 10 questions at a time for a property. */
const AT_ONCE = 5

const SERVERS = 'activeUsers'
/** What a server says about itself, which is all that Google can also break the last minutes down by. */
const TRAITS = { version: 'customUser:version', rust: 'customUser:rust', channel: 'customUser:channel', platform: 'customUser:platform', edition: 'customUser:edition', country: 'country' }

/** Which plugins cause trouble. */
const pluginTrouble = (days: [string, string]): Record<string, Question> => ({
  slow: { dimensions: ['customEvent:hook', 'customEvent:plugin'], metrics: ['customEvent:total_ms', 'customEvent:count', SERVERS], event: 'slow_hook', days, by: 'customEvent:total_ms' },
  failed: { dimensions: ['customEvent:plugin', 'customEvent:stage', 'customEvent:error_code', 'customEvent:error'], metrics: [SERVERS, 'eventCount'], event: 'plugin_failed', days, by: SERVERS },
})

/** The last 30 minutes. A server gives a sign of life every 5, so 10 minutes hold all that are online. */
export const LIVE: Record<string, Question> = {
  online: { metrics: [SERVERS], minutes: [9, 0] },
  before: { metrics: [SERVERS], minutes: [29, 20] },
  ...Object.fromEntries(Object.entries(TRAITS).map(([name, trait]) => [name, { dimensions: [trait], metrics: [SERVERS], minutes: [9, 0], by: SERVERS }])),
  events: { dimensions: ['eventName'], metrics: ['eventCount'], by: 'eventCount' },
  minutes: { dimensions: ['minutesAgo'], metrics: ['eventCount'] },
}

/** Yesterday and today, for what Google can't tell about the last minutes. It also refuses to count events there by what a server says about itself. */
export const TODAY: Record<string, Question> = {
  trouble: { dimensions: ['eventName', TRAITS.version], metrics: ['eventCount'], days: ['yesterday', 'today'], by: 'eventCount', limit: 1000 },
  hours: { dimensions: ['dateHour'], metrics: [SERVERS], days: ['yesterday', 'today'] },
  serversToday: { metrics: [SERVERS, 'newUsers'], days: ['today', 'today'] },
  serversYesterday: { metrics: [SERVERS, 'newUsers'], days: ['yesterday', 'yesterday'] },
  eventsToday: { dimensions: ['eventName'], metrics: ['eventCount'], days: ['today', 'today'], by: 'eventCount' },
  eventsYesterday: { dimensions: ['eventName'], metrics: ['eventCount'], days: ['yesterday', 'yesterday'], by: 'eventCount' },
  ...pluginTrouble(['yesterday', 'today']),
}

export function questionsFor(range: number): Record<string, Question> {
  const days: [string, string] = [`${range}daysAgo`, 'yesterday']
  const last: [string, string] = ['yesterday', 'yesterday']
  return {
    trend: { dimensions: ['date'], metrics: [SERVERS, 'newUsers'], days, limit: 400 },
    total: { metrics: [SERVERS, 'newUsers'], days },
    versions: { dimensions: ['date', TRAITS.version], metrics: [SERVERS], days, limit: 20_000 },
    ...Object.fromEntries(Object.entries(TRAITS).map(([name, trait]) => [name, { dimensions: [trait], metrics: [SERVERS], days: last, by: SERVERS }])),
    size: { dimensions: ['customUser:plugin_range'], metrics: [SERVERS], days: last, by: SERVERS },
    average: { metrics: ['averageCustomEvent:plugin_count', 'averageCustomEvent:plugin_memory_kb', 'averageCustomEvent:startup_seconds'], event: 'on_server_initialized', days },
    types: { dimensions: ['customEvent:plugin_type'], metrics: ['customEvent:count', SERVERS], event: 'batch_plugin_types', days: last, by: 'customEvent:count' },
    events: { dimensions: ['eventName'], metrics: ['eventCount', SERVERS], days, by: 'eventCount' },
    ...pluginTrouble(days),
    errors: { dimensions: ['customEvent:error', 'customEvent:error_place'], metrics: [SERVERS, 'eventCount'], event: 'plugin_native_compile_fail', days, by: SERVERS },
    crashes: { dimensions: ['customEvent:last_version'], metrics: ['eventCount', SERVERS], event: 'unclean_shutdown', days, by: 'eventCount' },
    starts: { dimensions: [TRAITS.version], metrics: ['eventCount'], event: 'on_server_startup', days, by: 'eventCount' },
  }
}

export interface Stats {
  days: number
  at: number
  /** What Google answered. An answer that failed is null, so one missing dimension doesn't take the page down. */
  answers: Record<string, Row[] | null>
  /** Why answers are missing. */
  problems: string[]
}

export async function readStats(env: Env, days: number, asked = days ? questionsFor(days) : LIVE): Promise<Stats> {
  const questions = Object.entries(asked)
  const answers: Stats['answers'] = Object.fromEntries(questions.map(([name]) => [name, null]))
  const problems = new Set<string>()
  const waiting = [...questions]
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      try {
        answers[next[0]] = await ask(env, next[1])
      } catch (error) {
        problems.add((error as Error).message)
      }
    }
  }))
  return { days, at: Date.now(), answers, problems: [...problems] }
}

const known = new Map<number | 'today', { until: number; stats: Stats }>()

/** Keeps answers for a while, so many open pages don't ask Google the same thing. */
async function recent(env: Env, what: number | 'today'): Promise<Stats> {
  const last = known.get(what)
  if (last && last.until > Date.now()) return last.stats
  const stats = what === 'today' ? await readStats(env, 0, TODAY) : await readStats(env, what)
  const lasts = !what || stats.problems.length ? LIVE_LASTS : what === 'today' ? TODAY_LASTS : RANGE_LASTS
  known.set(what, { until: Date.now() + lasts, stats })
  return stats
}

/** The last minutes, together with yesterday and today. One after the other, to stay below what Google allows at a time. */
async function now(env: Env): Promise<Stats> {
  const live = await recent(env, 0)
  const today = await recent(env, 'today')
  return { ...live, answers: { ...live.answers, ...today.answers }, problems: [...new Set([...live.problems, ...today.problems])] }
}

/** For tests. */
export const forget = () => known.clear()

export async function sendStats(url: URL, env: Env) {
  const days = Number(url.searchParams.get('days') ?? 0)
  if (days !== 0 && !RANGES.includes(days)) return new Response(null, { status: 400 })
  const stats = days ? await recent(env, days) : await now(env)
  const isEmpty = Object.values(stats.answers).every((x) => x === null)
  return Response.json(stats, { status: isEmpty ? 502 : 200, headers: { 'Cache-Control': 'no-store' } })
}
