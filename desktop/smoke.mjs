/** Opens the packed app and waits for its start page, so a version that doesn't start never gets released: node smoke.mjs */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const PORT = 9333
const [folder = 'release/win-unpacked'] = process.argv.slice(2)
const app = spawn(join(folder, 'Carbon Suite.exe'), [`--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'carbon-suite-'))}`], { stdio: 'inherit' })
let ended = ''
app.on('error', (ex) => (ended = ex.message))
app.on('exit', (code) => (ended ||= `It closed with ${code}`))

/** What the page shows, or nothing while it isn't there. */
async function look() {
  const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((x) => x.json(), () => [])
  const page = pages.find((x) => x.type === 'page' && x.url.startsWith('app://'))
  if (!page) return ''
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  try {
    return await new Promise((resolve, reject) => {
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText' } }))
      socket.onmessage = ({ data }) => resolve(JSON.parse(data).result?.result?.value ?? '')
      socket.onerror = () => reject(new Error('No answer from the page'))
      setTimeout(resolve, 5000, '')
    })
  } catch {
    return ''
  } finally {
    socket.close()
  }
}

let text = ''
for (const end = Date.now() + 90_000; !ended && Date.now() < end && !text.includes('Map Editor'); await wait(500)) text = await look()
const isThere = text.includes('Map Editor')
app.kill()
if (!isThere) throw new Error(`The app didn't start. ${ended || `Its page shows: ${text.slice(0, 500) || 'nothing'}`}`)
console.log('The app starts.')
process.exit(0)
