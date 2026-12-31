import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { app, type BrowserWindow, ipcMain } from 'electron'
import type { AiConnection } from '../../app/tools/map-editor/model/desktop'
import { callEditor, dropCalls, startCalls } from './ai/calls'
import { fileFor } from './ai/copies'
import { mcpServer, PATH } from './ai/mcp'

/**
 * Lets AI programs on this computer work on the map that is open in the Map Editor. Off until somebody turns it on. Only
 * this computer reaches it, and only with the key.
 */

/** Tried first, and the ones after it. It stays the same from then on, as the AI program keeps the address. */
const PORT = 28940
const TRIES = 50

const file = () => join(app.getPath('userData'), 'map-ai.json')

interface Kept {
  isOn: boolean
  /** 0 until it was on once. */
  port: number
  key: string
}

let kept: Kept = { isOn: false, port: 0, key: '' }
let server: Server | null = null
let client = ''
let problem = ''
let window: () => BrowserWindow | null = () => null
/** Turning it on and off, one after the other. */
let changing: Promise<unknown> = Promise.resolve()

/** The command line of the app, which does the same. */
function commandPath() {
  const path = join(process.resourcesPath, 'map-ai.cmd')
  return app.isPackaged && existsSync(path) ? path : ''
}

const stateNow = (): AiConnection => ({ isOn: !!server, address: `http://127.0.0.1:${kept.port}${PATH}`, key: kept.key, client, command: commandPath(), problem })
const show = () => window()?.webContents.send('ai', stateNow())

function keep() {
  try {
    writeFileSync(file(), JSON.stringify(kept))
  } catch {
    // Then it is off again next time.
  }
}

/** @param onWork Told whether an AI is at work, so the editor isn't slowed down behind other windows. */
export function startMapAi(current: () => BrowserWindow | null, onWork: (isWorking: boolean) => void) {
  window = current
  try {
    const { isOn, port, key } = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Kept>
    if (Number.isInteger(port) && typeof key === 'string' && key.length >= 32) kept = { isOn: isOn === true, port: port!, key }
  } catch {
    // The first time there is none.
  }
  startCalls(current, onWork)
  ipcMain.on('ai-watch', show)
  ipcMain.on('ai-set', (_event, isOn: unknown) => void set(isOn === true))
  ipcMain.on('ai-renew', () => {
    kept.key = newKey()
    client = ''
    keep()
    show()
  })
  ipcMain.handle('ai-file', (_event, name: unknown, path: unknown, mayReplace: unknown) => fileFor(String(name), typeof path === 'string' ? path : undefined, mayReplace === true))
  if (kept.isOn) void set(true, true)
}

export const leaveMapAi = dropCalls

const newKey = () => randomBytes(24).toString('base64url')

const listen = (on: Server, port: number) => new Promise<void>((resolve, reject) => {
  on.once('error', reject)
  on.listen(port, '127.0.0.1', () => {
    on.off('error', reject)
    resolve()
  })
})

/** @param isStart Nobody asked just now, so the port has to be the one that AI programs know. */
function set(isOn: boolean, isStart = false) {
  const work = changing.then(async () => {
    if (isOn === !!server) return
    problem = ''
    if (!isOn) {
      server!.close()
      server!.closeAllConnections()
      server = null
      client = ''
    } else {
      const { version } = app.isPackaged ? { version: app.getVersion() } : { version: '0.0.0' }
      kept.key ||= newKey()
      const known = kept.port || PORT
      const ports = isStart ? [known] : [known, ...Array.from({ length: TRIES }, (_, i) => PORT + i)]
      for (const port of ports) {
        const next = mcpServer({ version, key: () => kept.key, onClient: noteClient, call: callEditor })
        try {
          await listen(next, port)
          kept.port = port
          server = next
          break
        } catch {
          // Another program has it.
        }
      }
      if (!server) problem = isStart ? `Another program uses port ${known}, so AI programs can’t connect. Turn it on again to get another port, and give your AI the new address.` : 'No free port was found.'
    }
    // One that couldn't start tries again the next time.
    if (!isStart) kept.isOn = !!server
    keep()
  })
  changing = work.catch(() => {})
  return work.then(show)
}

function noteClient(name: string) {
  const short = name.slice(0, 60)
  if (short === client) return
  client = short
  show()
}
