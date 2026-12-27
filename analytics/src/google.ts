import type { Env } from './env.ts'

const TOKENS = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'

export interface Question {
  dimensions?: string[]
  metrics: string[]
  /** Only this event. */
  event?: string
  /** Only servers with one of these values, for each dimension. */
  only?: Record<string, string[]>
  /** First and last day, as Google names them: 2026-12-26, yesterday, 7daysAgo. Left out, it asks for the last 30 minutes. */
  days?: [string, string]
  /** Oldest and newest minute, for the last 30 minutes only. */
  minutes?: [number, number]
  /** What to sort by, biggest first. Otherwise it is sorted by the first dimension. */
  by?: string
  limit?: number
}

/** One line of an answer: what it is about, and its numbers. */
export type Row = [names: string[], values: number[]]

const text = (value: object | string) => btoa(typeof value === 'string' ? value : JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

let token: { value: string; until: number; key: string } | null = null

/** Trades the service account's key for a token that lasts an hour. */
async function readToken(env: Env) {
  if (!env.SERVICE_ACCOUNT) throw new Error('SERVICE_ACCOUNT is missing.')
  if (token && token.key === env.SERVICE_ACCOUNT && token.until > Date.now()) return token.value
  const { client_email, private_key } = JSON.parse(env.SERVICE_ACCOUNT) as { client_email: string; private_key: string }
  const der = Uint8Array.from(atob(private_key.replace(/-----[A-Z ]+-----|\s/g, '')), (x) => x.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const now = Math.floor(Date.now() / 1000)
  const claims = `${text({ alg: 'RS256', typ: 'JWT' })}.${text({ iss: client_email, scope: SCOPE, aud: TOKENS, iat: now, exp: now + 3600 })}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(claims))
  const response = await fetch(TOKENS, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${claims}.${text(String.fromCharCode(...new Uint8Array(signature)))}` }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Google refused the service account (${response.status}).`)
  const answer = await response.json<{ access_token: string; expires_in: number }>()
  token = { value: answer.access_token, until: Date.now() + (answer.expires_in - 120) * 1000, key: env.SERVICE_ACCOUNT }
  return token.value
}

/** Asks Google Analytics one question. */
export async function ask(env: Env, question: Question): Promise<Row[]> {
  const { dimensions = [], metrics, event, only = {}, days, minutes, by, limit = 100 } = question
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (!env.FAKE_GOOGLE) headers.Authorization = `Bearer ${await readToken(env)}`
  const first = dimensions[0]
  const filters = [
    ...(event ? [{ filter: { fieldName: 'eventName', stringFilter: { value: event } } }] : []),
    ...Object.entries(only).map(([fieldName, values]) => ({ filter: { fieldName, inListFilter: { values, caseSensitive: true } } })),
  ]
  const response = await fetch(`${env.FAKE_GOOGLE ?? 'https://analyticsdata.googleapis.com'}/v1beta/properties/${env.PROPERTY}:${days ? 'runReport' : 'runRealtimeReport'}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      dimensions: dimensions.map((name) => ({ name })),
      metrics: metrics.map((name) => ({ name })),
      ...(days && { dateRanges: [{ startDate: days[0], endDate: days[1] }] }),
      ...(minutes && { minuteRanges: [{ startMinutesAgo: minutes[0], endMinutesAgo: minutes[1] }] }),
      ...(filters.length && { dimensionFilter: filters.length === 1 ? filters[0] : { andGroup: { expressions: filters } } }),
      ...(first && { orderBys: [by ? { metric: { metricName: by }, desc: true } : { dimension: { dimensionName: first } }] }),
      limit,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const problem = await response.json<{ error?: { message?: string } }>().catch(() => null)
    throw new Error(problem?.error?.message ?? `Google answered with an error (${response.status}).`)
  }
  const { rows = [] } = await response.json<{ rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] }>()
  return rows.map((x) => [(x.dimensionValues ?? []).map((v) => v.value), (x.metricValues ?? []).map((v) => Number(v.value))])
}
