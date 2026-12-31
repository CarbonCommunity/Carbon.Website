import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, ipcMain } from 'electron'
import { isLanguage, type Language, language } from '../../app/lib/languages'
import type { AppUpdate, ToolId, Waits, Work } from '../../app/tools/map-editor/model/desktop'
import { writeLanguage } from './language'
import { CantWrite, clean, isNewer, newest, prepare, putInPlace, type Release } from './portable'
import { isTool, openTools, senderOf, tellAll, windowOf } from './windows'

const EVERY = 4 * 60 * 60 * 1000
/** Time to say no before the app restarts by itself (s). It never does while somebody uses a tool. */
const UNUSED = 15
/** After something couldn't be kept (s). */
const AGAIN = 60
/** How long a window may take to keep its work (ms). */
const PATIENCE = 60_000

/** Only releases get a version. Without one, somebody built the app to try their own code, and a release would take its place. */
export const isRelease = app.isPackaged && app.getVersion() !== '0.0.0'

/** The version that is downloaded and only has to be put in place. */
let ready = ''
/** Set once the app closes for the new version or another language, until it is closed or somebody decides to stay. */
let isRestarting = false
/** What it opens in after that, when somebody picked another one. */
let newLanguage: Language | null = null
let update: AppUpdate | null = null
/** The newer version, once there is one. */
let found: Release | null = null

// ---------- Between two runs ----------

/** The version the app closed for, and the tools that were open. If that version still has to be put in place after that, it didn't work, and trying by itself would never end. */
interface Restart {
  version: string
  tools: ToolId[]
}
const note = () => join(app.getPath('userData'), 'restart.json')

function lastRestart(): Restart | null {
  try {
    const { version, tools } = JSON.parse(readFileSync(note(), 'utf8')) as Restart
    return { version: String(version), tools: tools.filter(isTool) }
  } catch {
    return null
  }
}

/** What to open: the tools that were there before a new version, or the start page. */
export function toolsBefore(): ToolId[] {
  const tools = process.argv.includes('--updated') ? lastRestart()?.tools : null
  return tools?.length ? tools : ['home']
}

// ---------- What the windows are doing ----------

const works = new Map<ToolId, Work>()
const isWaiting = (x: unknown): x is Waits => x === '' || x === 'busy' || x === 'shared' || x === 'files'
const all = (): Work => {
  const list = [...works.values()]
  // The first of these is the hardest to end early.
  return { isInUse: list.some((x) => x.isInUse), waits: (['busy', 'files', 'shared'] as const).find((x) => list.some((y) => y.waits === x)) ?? '' }
}

function noteWork(change: () => void) {
  const before = all()
  change()
  const work = all()
  if (!update || (work.isInUse === before.isInUse && work.waits === before.waits)) return
  tell({ work, left: UNUSED })
}

/** The window is gone or starts over. */
export const forgetWork = (id: ToolId) => noteWork(() => works.delete(id))

function tell(change: Partial<AppUpdate>) {
  if (!update) return
  update = { ...update, ...change }
  tellAll('update', update)
}

// ---------- Restarting ----------

export function stay() {
  if (!isRestarting) return
  isRestarting = false
  newLanguage = null
  rmSync(note(), { force: true })
  if (update) tell({ isLeaving: false, left: UNUSED })
}

/** Starts again if that is why the app closes: in the new version, or in another language. Gives whether it is. */
export function installIfAsked() {
  if (!isRestarting) return false
  if (newLanguage) {
    try {
      writeLanguage(newLanguage)
    } catch {
      // Then it stays as it is.
    }
  }
  // Putting a new version in place starts the app, too.
  if (!ready) app.relaunch({ args: [...process.argv.slice(1).filter((x) => x.startsWith('--') || !app.isPackaged).filter((x) => x !== '--updated'), '--updated'] })
  app.quit()
  return true
}

let round = 0
/** Has a window keep its work. Gives whether it can close without losing any. */
function keep(id: ToolId) {
  const window = windowOf(id)
  // Before the page is up there is nothing to keep.
  if (!window || !works.has(id)) return Promise.resolve(true)
  const number = ++round
  return new Promise<boolean>((resolve) => {
    const done = (isKept: boolean) => {
      clearTimeout(timer)
      ipcMain.off('kept', hear)
      window.off('closed', gone)
      resolve(isKept)
    }
    const hear = (_event: unknown, answered: unknown, isKept: unknown) => answered === number && done(isKept === true)
    const gone = () => done(true)
    const timer = setTimeout(done, PATIENCE, false)
    ipcMain.on('kept', hear)
    window.on('closed', gone)
    window.webContents.send('keep', number)
  })
}

const PROBLEMS: Partial<Record<ToolId, string>> = {
  'map-editor': 'The newest changes to your map couldn’t be kept on this computer. Save it with Ctrl S, then try again.',
  'layout-designer': 'Your layouts couldn’t be saved. Save them as a file in the Layout Designer, then try again.',
  'control-panel': 'There are files you changed or shots you made in the Control Panel that aren’t saved yet. Save or export them there, then try again.',
}

async function restart() {
  if (!ready || !update || update.isLeaving) return
  tell({ isLeaving: true, problem: '' })
  const problem = await closeAll()
  if (problem) tell({ isLeaving: false, left: AGAIN, problem })
}

let isChanging = false
async function changeLanguage(id: Language) {
  if (id === language || isChanging || isRestarting || update?.isLeaving) return
  isChanging = true
  newLanguage = id
  const problem = await closeAll()
  isChanging = false
  if (!problem) return
  newLanguage = null
  dialog.showMessageBoxSync({ type: 'warning', message: 'The language didn’t change yet', detail: problem })
}

/** Closes all windows, to open them again after a restart. Gives why that isn't possible now. */
async function closeAll(): Promise<string> {
  // All of them first: once a window is closed, there is no way back.
  const tools = openTools()
  const kept = await Promise.all(tools.map(keep))
  const failed = tools.find((_x, i) => !kept[i])
  if (failed) return PROBLEMS[failed] ?? 'Something isn’t saved yet.'
  try {
    writeFileSync(note(), JSON.stringify({ version: ready, tools } satisfies Restart))
  } catch {
    // Then it only opens the start page after this.
  }
  isRestarting = true
  // One by one: something may have been changed in the last moment, and they can still decide to stay.
  for (const id of tools) {
    const window = windowOf(id)
    if (!window) continue
    const isClosed = new Promise<void>((resolve) => window.once('closed', resolve))
    window.close()
    while (isRestarting && windowOf(id) === window) await Promise.race([isClosed, new Promise((resolve) => setTimeout(resolve, 100))])
    if (!isRestarting) break
  }
  return ''
}

let last = Date.now()
function tick() {
  const now = Date.now()
  // After the computer slept, there is still time.
  const passed = Math.min(2, (now - last) / 1000)
  last = now
  if (update?.state !== 'ready' || update.hasFailed || update.isPostponed || update.isLeaving || update.work.isInUse || update.work.waits) return
  const left = Math.max(0, update.left - passed)
  tell({ left })
  if (!left) void restart()
}

// ---------- What people picked ----------

const settings = () => join(app.getPath('userData'), 'updates.json')

function wantsAutomatic(): boolean {
  try {
    return JSON.parse(readFileSync(settings(), 'utf8')).isAutomatic === true
  } catch {
    return false
  }
}

function setAutomatic(isAutomatic: boolean) {
  try {
    writeFileSync(settings(), JSON.stringify({ isAutomatic }))
  } catch {
    // Then it only counts until the app closes.
  }
  tell({ isAutomatic })
  if (isAutomatic) void download()
}

// ---------- Looking for new versions ----------

/** What is new since the version that runs. */
const newsOf = ({ news }: Release) => (Array.isArray(news) ? news.filter((x) => isNewer(x.version, app.getVersion()) && x.changes.length) : [])
const reason = (ex: unknown) => console.warn('Update:', ex instanceof Error ? ex.message : ex)

/** Only looks. Without internet it does again later. */
async function check(isAsked: boolean) {
  if (!update || update.isChecking || update.state === 'loading' || update.state === 'ready') return
  tell({ isChecking: true, problem: '' })
  try {
    const release = await newest()
    // Trying again by itself wouldn't change anything about the folder.
    const isBlocked = update.state === 'blocked' && release?.version === update.version
    if (!release) tell({ isChecking: false, state: 'none', version: update.current, news: [] })
    else if (isBlocked) tell({ isChecking: false })
    else {
      found = release
      const hasFailed = release.version === lastRestart()?.version
      tell({ isChecking: false, state: 'available', version: release.version, size: release.size || 0, news: newsOf(release), hasFailed })
      if (update.isAutomatic && !hasFailed) await download()
    }
  } catch (ex) {
    reason(ex)
    tell({ isChecking: false, problem: isAsked ? 'The app couldn’t look for a new version. Try again when you’re online.' : '' })
  }
}

/** Downloads the new version beside the app, while people go on working. */
async function download() {
  if (!update || !found || (update.state !== 'available' && update.state !== 'blocked')) return
  tell({ state: 'loading', part: 0, problem: '' })
  let told = 0
  const onPart = (part: number) => {
    if (Date.now() - told < 200) return
    told = Date.now()
    tell({ part })
  }
  try {
    await prepare(found, onPart)
    ready = found.version
    tell({ state: 'ready', part: 1, left: UNUSED, isPostponed: false })
  } catch (ex) {
    reason(ex)
    tell(ex instanceof CantWrite ? { state: 'blocked' } : { state: 'available', problem: 'The download didn’t work. Try again.' })
  }
}

/** Looks for new releases on GitHub and tells the pages. Unless somebody turned on automatic updates, nothing else happens by itself. */
export function startUpdates() {
  ipcMain.on('work', (event, work: Work) => {
    const id = openTools().find((x) => windowOf(x) === senderOf(event))
    if (id && isWaiting(work?.waits)) noteWork(() => works.set(id, { isInUse: !!work.isInUse, waits: work.waits }))
  })
  ipcMain.on('set-language', (_event, id: unknown) => isLanguage(id) && void changeLanguage(id))
  ipcMain.on('watch-update', (event) => event.sender.send('update', update))
  if (!isRelease) return

  const current = app.getVersion()
  update = { version: current, current, state: 'none', isChecking: false, isAutomatic: wantsAutomatic(), part: 0, size: 0, news: [], left: UNUSED, isPostponed: false, hasFailed: false, isLeaving: false, problem: '', work: all() }
  // Whoever closes the app before it restarts gets the downloaded version then.
  app.on('will-quit', () => ready && putInPlace(isRestarting))

  ipcMain.on('check-for-update', (_event, isAsked: unknown) => void check(isAsked === true))
  ipcMain.on('update-app', () => void download())
  ipcMain.on('update-automatic', (_event, isAutomatic: unknown) => setAutomatic(isAutomatic === true))
  ipcMain.on('restart', () => void restart())
  ipcMain.on('postpone', () => tell({ isPostponed: true }))
  setInterval(tick, 500)
  void clean()
  void check(false)
  setInterval(() => void check(false), EVERY)
}
