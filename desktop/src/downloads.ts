import { existsSync } from 'node:fs'
import { join, parse } from 'node:path'
import { app, ipcMain, type Session, shell } from 'electron'

/** Files that a page wants in the Downloads folder without a question, by the address it has for them, and what became of each. */
const wanted = new Map<string, { path: Promise<string | null>; answer: (path: string | null) => void }>()
/** Those that are being written, so two with the same name don't end up in one. */
const taken = new Set<string>()

/** What is there already stays: the new one gets a number. */
function freePath(name: string) {
  const { name: word, ext } = parse(name)
  const folder = app.getPath('downloads')
  let path = join(folder, name)
  for (let number = 2; existsSync(path) || taken.has(path); number++) path = join(folder, `${word} (${number})${ext}`)
  taken.add(path)
  return path
}

export function startDownloads(session: Session) {
  /** The last one that is there, for looking at it. */
  let last = ''
  ipcMain.handle('expect-download', (_event, url: unknown) => {
    // Only what the page made itself.
    if (typeof url !== 'string' || !url.startsWith('blob:')) return
    let answer: (path: string | null) => void = () => {}
    const path = new Promise<string | null>((resolve) => (answer = resolve))
    wanted.set(url, { path, answer })
  })
  ipcMain.handle('downloaded', async (_event, url: string) => {
    const path = (await wanted.get(url)?.path) ?? null
    wanted.delete(url)
    return path !== null
  })
  ipcMain.on('show-download', () => last && shell.showItemInFolder(last))
  session.on('will-download', (_event, item) => {
    const file = wanted.get(item.getURL())
    // Everything else asks where it should go.
    if (!file) return
    const path = freePath(item.getFilename())
    item.setSavePath(path)
    item.once('done', (_done, state) => {
      taken.delete(path)
      if (state === 'completed') last = path
      file.answer(state === 'completed' ? path : null)
    })
  })
}
