import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { beforeEach, test } from 'node:test'
import worker from '../src/index.ts'
import { ask } from '../src/google.ts'
import { seal, SESSION_PURPOSE } from '../src/sign-in.ts'
import { forget, LIVE, TODAY, narrow, questionsFor, readStats } from '../src/stats.ts'

const ORIGIN = 'https://analytics.test'
const STEAM_ID = '76561190000000001'
const FAKE = 'http://google.test'
const env: any = {
  SIGN_INS: { limit: async () => ({ success: true }) }, DEVELOPERS: `steam:${STEAM_ID}, google:dev@example.com, github:583231`, PROPERTY: '1', FAKE_GOOGLE: FAKE,
  GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret', GITHUB_CLIENT_ID: 'hub', GITHUB_CLIENT_SECRET: 'hub-secret', SESSION_SECRET: 'x'.repeat(40),
}

const call = (path: string, init?: RequestInit) => worker.fetch(new Request(`${ORIGIN}${path}`, init) as any, env)
const cookiesOf = (response: Response) => response.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ')
const sessionOf = async (id: string, lasts = 60) => ({ headers: { Cookie: `__Host-session=${await seal(env, SESSION_PURPOSE, { id, name: id }, lasts)}` } })

/** Stands in for Google. What `answer` returns for a question becomes its rows. */
function google(answer: (question: any, url: string) => [string[], number[]][] | Response = () => []) {
  const asked: { url: string; question: any }[] = []
  globalThis.fetch = (async (url: any, init: any) => {
    const question = JSON.parse(init.body)
    asked.push({ url: String(url), question })
    const rows = answer(question, String(url))
    return rows instanceof Response ? rows : Response.json({ rows: rows.map(([names, values]) => ({ dimensionValues: names.map((value) => ({ value })), metricValues: values.map((x) => ({ value: String(x) })) })) })
  }) as any
  return asked
}

beforeEach(() => {
  forget()
  google()
})

test('questions are put the way Google wants them', async () => {
  const asked = google(() => [[['OnTick', 'Slow'], [751, 5]]])
  const rows = await ask(env, { dimensions: ['customEvent:hook', 'customEvent:plugin'], metrics: ['customEvent:total_ms', 'customEvent:count'], event: 'slow_hook', days: ['7daysAgo', 'yesterday'], by: 'customEvent:total_ms' })
  assert.deepEqual(rows, [[['OnTick', 'Slow'], [751, 5]]])
  assert.equal(asked[0]!.url, `${FAKE}/v1beta/properties/1:runReport`)
  assert.deepEqual(asked[0]!.question, {
    dimensions: [{ name: 'customEvent:hook' }, { name: 'customEvent:plugin' }], metrics: [{ name: 'customEvent:total_ms' }, { name: 'customEvent:count' }],
    dateRanges: [{ startDate: '7daysAgo', endDate: 'yesterday' }], dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'slow_hook' } } },
    orderBys: [{ metric: { metricName: 'customEvent:total_ms' }, desc: true }], limit: 100,
  })
  await ask(env, { metrics: ['activeUsers'], minutes: [9, 0] })
  assert.equal(asked[1]!.url, `${FAKE}/v1beta/properties/1:runRealtimeReport`)
  assert.deepEqual(asked[1]!.question, { dimensions: [], metrics: [{ name: 'activeUsers' }], minuteRanges: [{ startMinutesAgo: 9, endMinutesAgo: 0 }], limit: 100 })
})

test('the last minutes only use what Google allows there', () => {
  const dimensions = /^(customUser:\w+|country|eventName|minutesAgo)$/
  for (const question of Object.values(LIVE)) {
    assert.ok(!question.days)
    assert.ok((question.dimensions ?? []).every((x) => dimensions.test(x)))
    assert.ok(question.metrics.every((x) => ['activeUsers', 'eventCount'].includes(x)))
    assert.ok(!question.dimensions?.some((x) => x.startsWith('customUser:')) || (question.dimensions.length === 1 && question.metrics.join() === 'activeUsers'))
    assert.ok(!question.minutes || question.minutes[0] <= 29)
  }
})

test('a filter narrows down every question that Google can narrow down', async () => {
  const asked = google((question) => [[question.dimensions.map(() => 'x'), question.metrics.map(() => 1)]])
  const me = await sessionOf(`steam:${STEAM_ID}`)
  const { answers } = await (await call('/api/stats?version=2&version=1&platform=linux', me)).json() as any
  assert.deepEqual(Object.keys(answers), [...Object.keys(LIVE).filter((x) => x !== 'events' && x !== 'minutes'), ...Object.keys(TODAY)])
  const only = [['customUser:version', ['1', '2']], ['customUser:platform', ['linux']]].map(([fieldName, values]) => ({ filter: { fieldName, inListFilter: { values, caseSensitive: true } } }))
  assert.deepEqual(asked[0]!.question.dimensionFilter, { andGroup: { expressions: only } })
  for (const { question } of asked) assert.deepEqual(question.dimensionFilter.andGroup.expressions.slice(-2), only)
  const first = asked.length
  await call('/api/stats?platform=linux&version=1&version=2', me)
  assert.equal(asked.length, first)
  await call('/api/stats', me)
  assert.equal(asked.length, first + Object.keys(LIVE).length + Object.keys(TODAY).length)
  assert.equal(narrow(LIVE, {}), LIVE)
  assert.equal((await call('/api/stats?version=', me)).status, 400)
})

test('the values to filter by are only for developers', async () => {
  google(() => [[['b'], [2]], [['a'], [1]]])
  assert.equal((await call('/api/values')).status, 401)
  const values = await (await call('/api/values', await sessionOf(`steam:${STEAM_ID}`))).json() as any
  assert.deepEqual(Object.keys(values), ['version', 'channel', 'edition', 'rust', 'platform'])
  assert.deepEqual(values.version, ['b', 'a'])
})

test('the service account signs in once', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const account = JSON.stringify({ client_email: 'reader@test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
  const real = { ...env, FAKE_GOOGLE: undefined, SERVICE_ACCOUNT: account }
  const tokens: string[] = []
  const used: string[] = []
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url) !== 'https://oauth2.googleapis.com/token') {
      used.push(init.headers.Authorization)
      return Response.json({})
    }
    tokens.push(init.body.get('assertion'))
    return Response.json({ access_token: 'token', expires_in: 3600 })
  }) as any
  assert.deepEqual(await ask(real, { metrics: ['activeUsers'] }), [])
  await ask(real, { metrics: ['activeUsers'] })
  assert.deepEqual(used, ['Bearer token', 'Bearer token'])
  assert.equal(tokens.length, 1)
  const [head, claims, signature] = tokens[0]!.split('.')
  assert.ok(verify('RSA-SHA256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature!, 'base64url')))
  const said = JSON.parse(Buffer.from(claims!, 'base64url').toString())
  assert.equal(said.iss, 'reader@test')
  assert.equal(said.scope, 'https://www.googleapis.com/auth/analytics.readonly')
})

test('one answer that fails leaves the others', async () => {
  google((question) => (question.dimensions[0]?.name === 'customUser:rust' ? Response.json({ error: { message: 'Field customUser:rust is not a valid dimension.' } }, { status: 400 }) : [[['x'], [1]]]))
  const stats = await readStats(env, 7)
  assert.equal(stats.answers.rust, null)
  assert.deepEqual(stats.answers.version, [[['x'], [1]]])
  assert.deepEqual(stats.problems, ['Field customUser:rust is not a valid dimension.'])
  assert.deepEqual(Object.keys(stats.answers), Object.keys(questionsFor(7)))
})

test('no more than five questions at a time, and answers are kept for a while', async () => {
  let running = 0
  let most = 0
  let count = 0
  globalThis.fetch = (async () => {
    count++
    most = Math.max(most, ++running)
    await new Promise((done) => setTimeout(done, 2))
    running--
    return Response.json({})
  }) as any
  const me = await sessionOf(`steam:${STEAM_ID}`)
  assert.equal((await call('/api/stats?days=30', me)).status, 200)
  const first = count
  await call('/api/stats?days=30', me)
  assert.equal(count, first)
  assert.equal(most, 5)
})

test('yesterday and today are asked for less often than the last minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const asked = google((question) => [[question.dimensions.map(() => 'x'), question.metrics.map(() => 1)]])
  const me = await sessionOf(`steam:${STEAM_ID}`, 3600)
  const { answers, problems } = await (await call('/api/stats', me)).json() as any
  assert.deepEqual(Object.keys(answers), [...Object.keys(LIVE), ...Object.keys(TODAY)])
  assert.deepEqual(problems, [])
  const first = asked.length
  t.mock.timers.tick(60_000)
  await call('/api/stats', me)
  assert.equal(asked.length - first, Object.keys(LIVE).length)
  t.mock.timers.tick(10 * 60_000)
  await call('/api/stats', me)
  assert.equal(asked.length, first * 2 + Object.keys(LIVE).length)
})

test('a page without any answer says why', async () => {
  google(() => Response.json({ error: { message: 'User does not have sufficient permissions for this property.' } }, { status: 403 }))
  const response = await call('/api/stats', await sessionOf(`steam:${STEAM_ID}`))
  assert.equal(response.status, 502)
  assert.deepEqual((await response.json() as any).problems, ['User does not have sufficient permissions for this property.'])
})

test('only developers get the numbers', async () => {
  assert.equal((await call('/api/stats')).status, 401)
  assert.equal((await call('/api/stats', await sessionOf('steam:76561190000000002'))).status, 403)
  assert.equal((await call('/api/stats', await sessionOf(`steam:${STEAM_ID}`))).status, 200)
  assert.equal((await call('/api/stats', await sessionOf(`steam:${STEAM_ID}`, -1))).status, 401)
  assert.equal((await call('/api/stats?days=8', await sessionOf(`steam:${STEAM_ID}`))).status, 400)
  const changed = (await sessionOf('steam:1')).headers.Cookie.split('.')[1]
  const forged = `${btoa(JSON.stringify({ id: `steam:${STEAM_ID}`, purpose: SESSION_PURPOSE, until: 9e15 })).replace(/=+$/, '')}.${changed}`
  assert.equal((await call('/api/stats', { headers: { Cookie: `__Host-session=${forged}` } })).status, 401)
  const pending = `__Host-session=${await seal(env, 'steam', { id: `steam:${STEAM_ID}` }, 60)}`
  assert.equal((await call('/api/stats', { headers: { Cookie: pending } })).status, 401)
})

const CONFIRMED = 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n'
async function steamReturn(change: (answer: URLSearchParams) => void = () => {}, reply = CONFIRMED) {
  const started = await call('/auth/steam')
  const asked = new URL(started.headers.get('Location')!).searchParams
  const id = `https://steamcommunity.com/openid/id/${STEAM_ID}`
  const answer = new URLSearchParams({
    state: new URL(asked.get('openid.return_to')!).searchParams.get('state')!,
    'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'id_res', 'openid.op_endpoint': 'https://steamcommunity.com/openid/login', 'openid.claimed_id': id, 'openid.identity': id,
    'openid.return_to': asked.get('openid.return_to')!, 'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
  })
  change(answer)
  globalThis.fetch = (async () => new Response(reply)) as any
  return call(`/auth/steam/return?${answer}`, { headers: { Cookie: cookiesOf(started) } })
}

test('Steam signs people in', async () => {
  const done = await steamReturn()
  google()
  assert.equal(done.headers.get('Location'), '/')
  assert.equal((await call('/api/stats', { headers: { Cookie: cookiesOf(done) } })).status, 200)
})

test('answers Steam did not give this site are refused', async () => {
  const other = 'https://steamcommunity.com/openid/id/76561190000000002'
  for (const [change, reply] of [
    [() => {}, CONFIRMED.replace('true', 'false')],
    [() => {}, 'is_valid:true\n'],
    [(x: URLSearchParams) => x.delete('openid.ns'), CONFIRMED],
    [(x: URLSearchParams) => (x.append('openid.claimed_id', other), x.append('openid.identity', other)), CONFIRMED],
    [(x: URLSearchParams) => x.append('openid.return_to', 'https://evil.example/auth/steam/return'), CONFIRMED],
    // Whatever Steam makes of these names, it must not be asked about them.
    [(x: URLSearchParams) => x.append('openid.claimed.id', other), CONFIRMED],
    [(x: URLSearchParams) => x.append('openid.identity\0x', other), CONFIRMED],
    [(x: URLSearchParams) => x.append('state', 'other'), CONFIRMED],
    [(x: URLSearchParams) => x.set('openid.claimed_id', `https://evil.example/openid/id/${STEAM_ID}`), CONFIRMED],
    [(x: URLSearchParams) => x.set('openid.return_to', 'https://evil.example/auth/steam/return'), CONFIRMED],
    [(x: URLSearchParams) => x.set('openid.signed', 'signed,op_endpoint'), CONFIRMED],
    [(x: URLSearchParams) => x.set('state', 'other'), CONFIRMED],
  ] as const) {
    const done = await steamReturn(change, reply)
    assert.match(done.headers.get('Location')!, /^\/\?problem=/)
    assert.doesNotMatch(cookiesOf(done), /__Host-session/)
  }
})

test('Google signs people in, with a verified address only', async () => {
  for (const [claims, isOk] of [[{}, true], [{ email_verified: false }, false], [{ aud: 'other' }, false], [{ nonce: 'other' }, false]] as const) {
    const started = await call('/auth/google')
    const asked = new URL(started.headers.get('Location')!).searchParams
    const token = { iss: 'https://accounts.google.com', aud: 'client', email: 'Dev@example.com', email_verified: true, nonce: asked.get('nonce'), exp: Date.now() / 1000 + 60, ...claims }
    globalThis.fetch = (async () => Response.json({ id_token: `x.${btoa(JSON.stringify(token))}.x` })) as any
    const done = await call(`/auth/google/return?code=1&state=${asked.get('state')}`, { headers: { Cookie: cookiesOf(started) } })
    google()
    assert.equal(done.headers.get('Location') === '/', isOk)
    if (isOk) assert.equal((await call('/api/stats', { headers: { Cookie: cookiesOf(done) } })).status, 200)
  }
})

test('GitHub signs people in by the number of their account', async () => {
  for (const [token, user, state, isOk] of [
    [{ access_token: 'token' }, { id: 583231, login: 'Dev' }, null, true],
    [{ access_token: 'token' }, { id: 7, login: '583231' }, null, false],
    [{ access_token: 'token' }, { id: '583231', login: 'Dev' }, null, false],
    [{ access_token: 'token' }, { id: 583231, login: 'Dev' }, 'other', false],
    [{ error: 'bad_verification_code' }, { id: 583231, login: 'Dev' }, null, false],
  ] as const) {
    const started = await call('/auth/github')
    const asked = new URL(started.headers.get('Location')!)
    assert.equal(asked.origin, 'https://github.com')
    assert.equal(asked.searchParams.get('redirect_uri'), `${ORIGIN}/auth/github/return`)
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url) !== 'https://api.github.com/user') return Response.json(token)
      assert.equal(init.headers.Authorization, 'Bearer token')
      return Response.json(user)
    }) as any
    const done = await call(`/auth/github/return?code=1&state=${state ?? asked.searchParams.get('state')}`, { headers: { Cookie: cookiesOf(started) } })
    google()
    assert.equal((await call('/api/stats', { headers: { Cookie: cookiesOf(done) } })).status === 200, isOk)
  }
})

test('GitHub is off without its ID and secret', async () => {
  const response = await worker.fetch(new Request(`${ORIGIN}/auth/github`) as any, { ...env, GITHUB_CLIENT_SECRET: undefined })
  assert.equal(response.status, 404)
})
