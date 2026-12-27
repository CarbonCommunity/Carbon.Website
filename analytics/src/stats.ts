import type { Env } from './env.ts'
import { ask, type Question, type Row } from './google.ts'

const RANGES = [7, 30, 90, 365]
/** How long answers are shown before Google is asked again (ms). */
const LIVE_LASTS = 55_000
const RANGE_LASTS = 30 * 60_000
/** Google allows 10 questions at a time for a property. */
const AT_ONCE = 5

const SERVERS = 'activeUsers'
/** What a server says about itself, which is all that Google can also break the last minutes down by. */
const TRAITS = { version: 'customUser:version', rust: 'customUser:rust', channel: 'customUser:channel', platform: 'customUser:platform', edition: 'customUser:edition', country: 'country' }

/** The last 30 minutes. A server gives a sign of life every 5, so 10 minutes hold all that are online. */
export const LIVE: Record<string, Question> = {
  online: { metrics: [SERVERS], minutes: [9, 0] },
  before: { metrics: [SERVERS], minutes: [29, 20] },
  ...Object.fromEntries(Object.entries(TRAITS).map(([name, trait]) => [name, { dimensions: [trait], metrics: [SERVERS], minutes: [9, 0], by: SERVERS }])),
  events: { dimensions: ['eventName'], metrics: ['eventCount'], by: 'eventCount' },
  // For the last minutes, Google refuses to count events by what a server says about itself. Whole days can be.
  trouble: { dimensions: ['eventName', TRAITS.version], metrics: ['eventCount'], days: ['yesterday', 'today'], by: 'eventCount', limit: 1000 },
  hours: { dimensions: ['dateHour'], metrics: [SERVERS], days: ['yesterday', 'today'] },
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
    slow: { dimensions: ['customEvent:hook', 'customEvent:plugin'], metrics: ['customEvent:total_ms', 'customEvent:count', SERVERS], event: 'slow_hook', days, by: 'customEvent:total_ms' },
    failed: { dimensions: ['customEvent:plugin', 'customEvent:stage', 'customEvent:error_code', 'customEvent:error'], metrics: [SERVERS, 'eventCount'], event: 'plugin_failed', days, by: SERVERS },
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

export async function readStats(env: Env, days: number): Promise<Stats> {
  const questions = Object.entries(days ? questionsFor(days) : LIVE)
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

const known = new Map<number, { until: number; stats: Stats }>()

/** Keeps answers for a while, so many open pages don't ask Google the same thing. */
async function recent(env: Env, days: number) {
  const last = known.get(days)
  if (last && last.until > Date.now()) return last.stats
  const stats = await readStats(env, days)
  known.set(days, { until: Date.now() + (days && !stats.problems.length ? RANGE_LASTS : LIVE_LASTS), stats })
  return stats
}

/** For tests. */
export const forget = () => known.clear()

export async function sendStats(url: URL, env: Env) {
  const days = Number(url.searchParams.get('days') ?? 0)
  if (days !== 0 && !RANGES.includes(days)) return new Response(null, { status: 400 })
  const stats = await recent(env, days)
  const isEmpty = Object.values(stats.answers).every((x) => x === null)
  return Response.json(stats, { status: isEmpty ? 502 : 200, headers: { 'Cache-Control': 'no-store' } })
}
