import { join } from 'node:path'
import { app, type BrowserWindow, dialog, ipcMain, Menu, protocol, session } from 'electron'
import { startDownloads } from './downloads'
import { ORIGIN, serveFiles } from './files'
import { leaveMapAi, startMapAi } from './map-ai'
import { startMapMaker, stopMaking } from './map-maker'
import { startMapTest, stop as stopMapTest } from './map-test'
import { openFrom, openMap, startMaps, stopSending } from './maps'
import { startScreens } from './screens'
import { takeOldData } from './old-data'
import { startSteam } from './steam'
import { forgetWork, installIfAsked, isRelease, startUpdates, stay, toolsBefore } from './updates'
import { isTool, openTool, senderOf, startWindows, windowOf } from './windows'

/** What the tools use. Everything else is refused. */
const ALLOWED = new Set(['fileSystem', 'fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write', 'persistent-storage', 'display-capture'])

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])
// Laptops with two graphics cards give apps the slow one unless asked.
app.commandLine.appendSwitch('force_high_performance_gpu')
// Even in a folder the user picked, Chromium leaves out every file that is in Program Files, without a word. Rust is there with Steam.
// It also refuses to write to a map that was opened from there, and doesn't ask with 'file-system-access-restricted' first.
// Only the app's own pages run in here, and they still see nothing the user didn't pick. Look at this again with a new Electron.
app.commandLine.appendSwitch('disable-features', 'FileSystemAccessDirectoryIterationBlocklistCheck,FileSystemAccessWriteBlocklistCheck')

/** The servers that test and make maps end together with the Map Editor, which can take a while. */
let ending: Promise<unknown> = Promise.resolve()

// Before anything looks into the app's folder.
const isMoved = !isRelease || takeOldData(join(app.getPath('appData'), 'Carbon Map Editor'), app.getPath('userData'))
if (!isMoved) {
  dialog.showErrorBox('Close Carbon Map Editor first', 'Carbon Suite takes its place, and brings your maps and settings along the first time you open it. Close Carbon Map Editor, then open Carbon Suite again.')
  app.exit()
}
// Two of them would write over each other's map.
else if (!app.requestSingleInstanceLock()) app.quit()
else {
  // So Windows shows its windows and its list of maps as one program in the taskbar.
  app.setAppUserModelId('gg.carbonmod.suite')
  app.on('second-instance', (_event, args, folder) => openFrom(args, folder) || openTool('home'))
  app.on('window-all-closed', () => void ending.then(() => installIfAsked() || app.quit()))
  void app.whenReady().then(start)
}

/** Why windows have to go on at full speed. */
const fast = new WeakMap<BrowserWindow, Set<string>>()

/** Windows gives a window behind others little of the processor, and opening or making a map took several times as long there. */
function stayFast(window: BrowserWindow, reason: string, isOn: boolean) {
  const reasons = fast.get(window) ?? new Set()
  fast.set(window, reasons)
  if (isOn) reasons.add(reason)
  else reasons.delete(reason)
  window.webContents.setBackgroundThrottling(!reasons.size)
}

function start() {
  Menu.setApplicationMenu(null)
  const own = session.defaultSession
  const isOurs = (url: string | undefined) => !!url && (url === ORIGIN || url.startsWith(`${ORIGIN}/`))
  serveFiles(own, import.meta.dirname)
  own.setPermissionRequestHandler((_contents, permission, answer, { requestingUrl }) => answer(ALLOWED.has(permission) && isOurs(requestingUrl)))
  own.setPermissionCheckHandler((_contents, permission, origin) => ALLOWED.has(permission) && isOurs(origin))
  // Chromium keeps pages out of Program Files, which is where Steam puts Rust. Only what the user picked gets here.
  own.on('file-system-access-restricted', (_event, { origin }, answer) => answer(isOurs(origin) ? 'allow' : 'deny'))

  startScreens(own)
  startDownloads(own)

  const editor = () => windowOf('map-editor')
  startWindows({
    onLeave: (id) => {
      forgetWork(id)
      if (id !== 'map-editor') return
      stopSending()
      leaveMapAi()
    },
    onClosed: (id) => {
      forgetWork(id)
      if (id !== 'map-editor') return
      stopSending()
      leaveMapAi()
      ending = Promise.allSettled([stopMapTest(), stopMaking()])
    },
    onStay: stay,
  })
  ipcMain.on('open-tool', (_event, id: unknown, hash: unknown) => isTool(id) && openTool(id, typeof hash === 'string' && hash.startsWith('#') ? hash : ''))
  ipcMain.on('open-map-file', (_event, path: unknown) => typeof path === 'string' && openMap(path))
  ipcMain.on('progress', (event, part: number | null) => {
    const window = senderOf(event)
    window?.setProgressBar(part ?? -1)
    if (window) stayFast(window, 'progress', part !== null)
  })

  startMaps(editor, () => openTool('map-editor'))
  startSteam()
  startMapTest(editor)
  startMapMaker(editor)
  startMapAi(editor, (isWorking) => {
    const window = editor()
    if (window) stayFast(window, 'ai', isWorking)
  })
  // A map opened by a double click goes straight to the editor.
  if (!openFrom(process.argv, process.cwd())) for (const id of toolsBefore()) openTool(id)
  startUpdates()
}
