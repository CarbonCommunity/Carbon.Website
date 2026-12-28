import type { Env } from './env.ts'

const SESSION = '__Host-session'
const PENDING = '__Host-sign-in'
/** What a session is signed for. Another name signs everyone out. */
export const SESSION_PURPOSE = 'session-2'
/** How long someone stays signed in (s). */
const SESSION_LASTS = 14 * 24 * 60 * 60
/** How long someone may take to sign in (s). */
const PENDING_LASTS = 10 * 60

const STEAM = 'https://steamcommunity.com/openid/login'
const OPENID = 'http://specs.openid.net/auth/2.0'
const STEAM_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle']
/** All that Steam answers with. With a name that is almost one of these, Steam could check another value than this reads. */
const STEAM_NAMES = ['ns', 'mode', ...STEAM_SIGNED, 'signed', 'sig'].map((x) => `openid.${x}`)

export interface Person {
  /** `steam:<Steam ID>`, `google:<email address>` or `github:<number of the account>`, as in DEVELOPERS. */
  id: string
  name: string
}

type Signed<T> = T & { purpose: string; until: number }

const encoder = new TextEncoder()
const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0))
const random = () => toText(crypto.getRandomValues(new Uint8Array(24)))

function keyOf(env: Env) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET is missing or shorter than 32 characters.')
  return crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

/** Signs a value, so a cookie can hold it. */
export async function seal(env: Env, purpose: string, value: object, lasts: number) {
  const body = toText(encoder.encode(JSON.stringify({ ...value, purpose, until: Date.now() + lasts * 1000 })))
  return `${body}.${toText(new Uint8Array(await crypto.subtle.sign('HMAC', await keyOf(env), encoder.encode(body))))}`
}

async function open<T>(env: Env, purpose: string, sealed: string | undefined): Promise<T | null> {
  const [body, signature] = sealed?.split('.') ?? []
  if (!body || !signature) return null
  try {
    if (!(await crypto.subtle.verify('HMAC', await keyOf(env), toBytes(signature), encoder.encode(body)))) return null
    const value = JSON.parse(new TextDecoder().decode(toBytes(body))) as Signed<T>
    return value.purpose === purpose && value.until > Date.now() ? value : null
  } catch {
    return null
  }
}

function cookieOf(request: Request, name: string) {
  return request.headers.get('Cookie')?.split(/;\s*/).find((x) => x.startsWith(`${name}=`))?.slice(name.length + 1)
}

const setCookie = (name: string, value: string, lasts: number) => `${name}=${value}; Path=/; Max-Age=${lasts}; HttpOnly; Secure; SameSite=Lax`

function goTo(address: string, ...cookies: string[]) {
  const headers = new Headers({ Location: address, 'Cache-Control': 'no-store' })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, { status: 302, headers })
}

export const hasGoogle = (env: Env) => !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET
export const hasGitHub = (env: Env) => !!env.GITHUB_CLIENT_ID && !!env.GITHUB_CLIENT_SECRET

export const personOf = (request: Request, env: Env) => open<Person>(env, SESSION_PURPOSE, cookieOf(request, SESSION))

/** Checked on every request, so taking someone off the list works right away. */
export function isDeveloper(person: Person, env: Env) {
  return env.DEVELOPERS.split(',').some((x) => x.trim().toLowerCase() === person.id.toLowerCase())
}

async function start(provider: string, url: URL, env: Env) {
  const state = random()
  const nonce = random()
  const back = `${url.origin}/auth/${provider}/return`
  const pending = setCookie(PENDING, await seal(env, provider, { state, nonce }, PENDING_LASTS), PENDING_LASTS)

  if (provider === 'steam') {
    return goTo(`${STEAM}?${new URLSearchParams({
      'openid.ns': OPENID,
      'openid.mode': 'checkid_setup',
      'openid.return_to': `${back}?state=${state}`,
      'openid.realm': url.origin,
      'openid.identity': `${OPENID}/identifier_select`,
      'openid.claimed_id': `${OPENID}/identifier_select`,
    })}`, pending)
  }
  if (provider === 'github') {
    // Without a scope, GitHub only tells what everyone can see.
    return goTo(`https://github.com/login/oauth/authorize?${new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      redirect_uri: back,
      state,
      allow_signup: 'false',
    })}`, pending)
  }
  return goTo(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: back,
    response_type: 'code',
    scope: 'openid email',
    state,
    nonce,
    prompt: 'select_account',
  })}`, pending)
}

/** Asks Steam whether it really gave this answer, and to this site. */
async function finishSteam(url: URL, state: string): Promise<Person | null> {
  const answer = url.searchParams
  const names = [...answer.keys()]
  if (new Set(names).size !== names.length || names.some((x) => x !== 'state' && !STEAM_NAMES.includes(x))) return null
  const get = (name: string) => answer.get(`openid.${name}`) ?? ''
  const id = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/.exec(get('claimed_id'))?.[1]
  const signed = get('signed').split(',')
  if (!id || get('ns') !== OPENID || get('mode') !== 'id_res' || get('op_endpoint') !== STEAM || get('identity') !== get('claimed_id')) return null
  if (get('return_to') !== `${url.origin}/auth/steam/return?state=${state}` || !STEAM_SIGNED.every((x) => signed.includes(x))) return null

  const question = new URLSearchParams([...answer].filter(([key]) => key.startsWith('openid.')))
  question.set('openid.mode', 'check_authentication')
  const response = await fetch(STEAM, { method: 'POST', body: question, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) return null
  const lines = (await response.text()).split('\n')
  if (!lines.includes(`ns:${OPENID}`) || !lines.includes('is_valid:true')) return null
  return { id: `steam:${id}`, name: id }
}

/** Trades the code for a token. It comes straight from Google over TLS, which stands in for checking its signature. */
async function finishGoogle(url: URL, nonce: string, env: Env): Promise<Person | null> {
  const code = url.searchParams.get('code')
  if (!code) return null
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${url.origin}/auth/google/return`,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) return null
  const { id_token } = await response.json<{ id_token?: string }>()
  const claims = JSON.parse(new TextDecoder().decode(toBytes(id_token?.split('.')[1] ?? ''))) as Record<string, unknown>
  const isOurs = claims.aud === env.GOOGLE_CLIENT_ID && ['https://accounts.google.com', 'accounts.google.com'].includes(String(claims.iss))
  if (!isOurs || claims.nonce !== nonce || claims.email_verified !== true || typeof claims.email !== 'string' || Number(claims.exp) * 1000 < Date.now()) return null
  return { id: `google:${claims.email.toLowerCase()}`, name: claims.email }
}

/** Trades the code for a token, and asks GitHub whose it is. The token isn't kept. */
async function finishGitHub(url: URL, env: Env): Promise<Person | null> {
  const code = url.searchParams.get('code')
  if (!code) return null
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      code,
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET!,
      redirect_uri: `${url.origin}/auth/github/return`,
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) return null
  const { access_token } = await response.json<{ access_token?: string }>()
  if (!access_token) return null
  const answer = await fetch('https://api.github.com/user', {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${access_token}`, 'User-Agent': 'carbon-analytics' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!answer.ok) return null
  const { id, login } = await answer.json<{ id?: unknown; login?: unknown }>()
  // The number stays the same. A name can be given up, and then belongs to whoever takes it next.
  if (!Number.isSafeInteger(id) || typeof login !== 'string') return null
  return { id: `github:${id}`, name: login }
}

export async function signIn(request: Request, url: URL, env: Env) {
  if (url.pathname === '/auth/sign-out') {
    if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) return new Response(null, { status: 405 })
    return new Response(null, { status: 204, headers: { 'Set-Cookie': setCookie(SESSION, '', 0) } })
  }

  const [, provider, isReturn] = /^\/auth\/(steam|google|github)(\/return)?$/.exec(url.pathname) ?? []
  if (!provider || request.method !== 'GET' || (provider === 'google' && !hasGoogle(env)) || (provider === 'github' && !hasGitHub(env))) return new Response(null, { status: 404 })
  if (!(await env.SIGN_INS.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' })).success) return new Response('Too many tries. Wait a minute.\n', { status: 429 })
  if (!isReturn) return start(provider, url, env)

  const clear = setCookie(PENDING, '', 0)
  const pending = await open<{ state: string; nonce: string }>(env, provider, cookieOf(request, PENDING))
  if (!pending || url.searchParams.get('state') !== pending.state) return goTo('/?problem=expired', clear)
  const person = await (provider === 'steam' ? finishSteam(url, pending.state) : provider === 'github' ? finishGitHub(url, env) : finishGoogle(url, pending.nonce, env)).catch(() => null)
  if (!person) return goTo('/?problem=refused', clear)
  return goTo('/', clear, setCookie(SESSION, await seal(env, SESSION_PURPOSE, person, SESSION_LASTS), SESSION_LASTS))
}
