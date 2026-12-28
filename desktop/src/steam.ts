import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ipcMain, net, shell } from 'electron'
import { locale } from '../../app/lib/languages'
import type { SignedIn, SteamAnswer } from '../../app/tools/map-editor/model/desktop'
import { bringUp, senderOf } from './windows'

/**
 * Signs in with Steam in the user's own browser, where they often are already and can see that it is Steam. Steam sends the
 * browser back to an address on this computer that the app listens on until then.
 */
const LOGIN = 'https://steamcommunity.com/openid/login'
const NAMESPACE = 'http://specs.openid.net/auth/2.0'
const ANYONE = `${NAMESPACE}/identifier_select`
const MUST_BE_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle']
/** All that Steam answers with, besides the state from the address. */
const NAMES = ['state', ...['ns', 'mode', ...MUST_BE_SIGNED, 'signed', 'sig'].map((x) => `openid.${x}`)]
/** How long someone may take at Steam (ms). */
const PATIENCE = 15 * 60_000

let stop: (() => void) | null = null

export function startSteam() {
  ipcMain.handle('steam-sign-in', async (event) => {
    const answer = await signIn()
    if (answer.id) bringUp(senderOf(event))
    return answer
  })
  ipcMain.handle('steam-confirm', async (event, state: unknown): Promise<SteamAnswer> => {
    if (typeof state !== 'string' || !/^[\w-]{20,100}$/.test(state)) return { answer: null }
    const answer = await confirm(state)
    if (answer.answer) bringUp(senderOf(event))
    return answer
  })
  ipcMain.on('steam-cancel', () => stop?.())
  ipcMain.handle('steam-name', (_event, id: unknown) => (typeof id === 'string' && /^7656119\d{10}$/.test(id) ? nameOf(id) : null))
}

type Open = (url: string) => Promise<void>
const inBrowser: Open = (url) => shell.openExternal(url)

/** Without an ID and a problem, nobody signed in. */
export async function signIn(open = inBrowser): Promise<SignedIn> {
  // Only the browser that was sent to Steam knows the state.
  const { value, problem } = await ask('/', randomBytes(24).toString('hex'), check, open)
  return { id: value, problem }
}

/**
 * For a game server, which wants its own state in the answer. Servers take answers that Steam made for this path on the computer of
 * whoever signs in: SteamSignIn.cs in the Carbon repository. Steam confirms an answer only once, so that is left to the server.
 */
export async function confirm(state: string, open = inBrowser): Promise<SteamAnswer> {
  const read = async ({ search, searchParams }: URL, returnTo: string): Promise<Outcome> => {
    if (searchParams.get('openid.mode') !== 'id_res') return { value: null }
    return searchParams.get('openid.return_to') === returnTo ? { value: search.slice(1) } : { value: null, problem: 'That wasn’t an answer from Steam.' }
  }
  const { value, problem } = await ask('/tools/control-panel/steam', state, read, open)
  return { answer: value, problem }
}

interface Outcome {
  value: string | null
  problem?: string
}

/** Sends the browser to Steam, and gives what `read` makes of the address it comes back with. */
function ask(path: string, state: string, read: (url: URL, returnTo: string) => Promise<Outcome>, open: Open): Promise<Outcome> {
  stop?.()
  return new Promise((resolve) => {
    let origin = ''
    let isAsking = false
    const returnTo = () => `${origin}${path}?state=${state}`

    const server: Server = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', origin)
      const reply = (status: number, title: string, text: string) => {
        response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' })
        response.end(pageOf(title, text))
      }
      if (request.method !== 'GET' || `http://${request.headers.host}` !== origin || url.pathname !== path || url.searchParams.get('state') !== state || isAsking) return reply(404, 'Nothing here', 'Carbon Suite didn’t ask for this.')
      isAsking = true
      const answer = await read(url, returnTo())
      if (answer.value) reply(200, 'Signed in', 'Go back to Carbon Suite. You can close this tab.')
      else reply(200, 'Not signed in', `${answer.problem ?? 'Steam didn’t say who you are.'} You can try again in Carbon Suite.`)
      finish(answer)
    })

    const timer = setTimeout(() => finish({ value: null }), PATIENCE)
    function finish(answer: Outcome) {
      clearTimeout(timer)
      if (stop === cancel) stop = null
      server.close()
      resolve(answer)
    }
    const cancel = () => finish({ value: null })
    stop = cancel

    server.on('error', () => finish({ value: null, problem: 'The app couldn’t listen for Steam’s answer on this computer.' }))
    server.listen(0, '127.0.0.1', () => {
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      const asked = new URLSearchParams({
        'openid.ns': NAMESPACE,
        'openid.mode': 'checkid_setup',
        'openid.return_to': returnTo(),
        'openid.realm': origin,
        'openid.identity': ANYONE,
        'openid.claimed_id': ANYONE,
      })
      open(`${LOGIN}?${asked}`).catch(() => finish({ value: null, problem: 'Your browser didn’t open.' }))
    })
  })
}

/** Reads what the browser brought back, and asks Steam if it is from there. */
async function check({ searchParams }: URL, returnTo: string): Promise<Outcome> {
  const get = (name: string) => searchParams.get(`openid.${name}`) ?? ''
  if (get('mode') !== 'id_res') return { value: null }

  const signed = get('signed').split(',')
  const id = /^https?:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/.exec(get('claimed_id'))?.[1]
  // With two values for one name, or a name that is almost one of these, Steam could look at the other one.
  const names = [...searchParams.keys()]
  const isPlain = new Set(names).size === names.length && names.every((x) => NAMES.includes(x))
  if (!id || !isPlain || get('op_endpoint') !== LOGIN || get('return_to') !== returnTo || MUST_BE_SIGNED.some((x) => !signed.includes(x))) return { value: null, problem: 'That wasn’t an answer from Steam.' }

  const fields = new URLSearchParams([...searchParams].filter(([name]) => name.startsWith('openid.')))
  fields.set('openid.mode', 'check_authentication')
  try {
    const response = await net.fetch(LOGIN, { method: 'POST', body: fields.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, credentials: 'omit', signal: AbortSignal.timeout(15_000), bypassCustomProtocolHandlers: true })
    if (!response.ok) throw new Error(`Steam answered ${response.status}`)
    return (await response.text()).split('\n').includes('is_valid:true') ? { value: id } : { value: null, problem: 'Steam didn’t confirm that.' }
  } catch {
    return { value: null, problem: 'Steam didn’t answer.' }
  }
}

/** The name on a public profile, or null when Steam doesn't say. */
export async function nameOf(id: string) {
  try {
    const response = await net.fetch(`https://steamcommunity.com/profiles/${id}?xml=1`, { credentials: 'omit', signal: AbortSignal.timeout(10_000), bypassCustomProtocolHandlers: true })
    if (!response.ok) return null
    return /<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/.exec(await response.text())?.[1]?.trim().slice(0, 64) || null
  } catch {
    return null
  }
}

const pageOf = (title: string, text: string) => `<!DOCTYPE html>
<html lang="${locale}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>
body { display: grid; place-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; background: #141312; color: #ece8e2; font: 16px/1.5 system-ui, sans-serif; }
h1 { margin: 0 0 6px; font-size: 26px; }
p { margin: 0; color: #a8a29a; }
</style>
<h1>${title}</h1>
<p>${text}</p>
</html>`
