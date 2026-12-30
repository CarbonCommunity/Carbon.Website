import { reactive, ref } from 'vue'
import { listFiles, MAX_FILE_SIZE, readFile, type FileEntry } from '../../server/files'
import { CallError } from '../../server/link'
import { loadPlugin, type PluginList } from '../../server/calls'
import type { ServerEntry } from '../../server/servers'
import type { ServerConnection } from '../../server/types'
import { folderOfPath, nameOfPath } from '../files/store'
import { withoutExtension } from '../format'
import { sendReload, settlePlugins } from '../plugin-actions'
import { sessionOf } from '../session'
import { messageOf } from '../toasts'
import { ClusterSync, keptSync, type Progress, type SyncRow } from './cluster-sync'
import type { Cluster } from './clusters'
import { changeFile, digestOf } from './file-changes'
import { joinShared, placesOf, toReal, type SharedPath } from './shared-paths'
import type { SyncReport } from './report'

export type FileKind = 'plugins' | 'configs' | 'files'

/** One file as it is on one server. */
export interface SharedFile {
  path: string
  size: number
  modified: number
  /** Of its text. Empty when it wasn't read, because no other server has it. */
  digest: string
  /** Why it can't be compared and copied. */
  problem: string
  /** What a plugin says about itself. */
  version: string
}

export interface FileRow extends SyncRow {
  id: SharedPath
  /** The rest of its path, as it is on the main server. */
  folder: string
  /** By the ID of the server. */
  on: Map<string, SharedFile>
}

export type FileState = 'same' | 'different' | 'missing' | 'extra' | 'none' | 'unreadable'

/** Enough for any folder of plugins and configs, without going through a whole disk. */
const MAX_FILES = 2000
const MAX_FOLDERS = 300
/** Carbon doesn't load what is in these. */
const NOT_PLUGINS = ['backups', 'debug', 'cszip_dev']
const NO_IDENTITY = 'It didn’t say where its folder in server/ is.'
const VERSION = /\[\s*Info\s*\(\s*"[^"]*"\s*,\s*"[^"]*"\s*,\s*"([^"]+)"/

/** What was read before, for as long as the size and time of the file stay. */
const read = new WeakMap<ServerConnection, Map<string, SharedFile>>()

async function readShared(link: ServerConnection, file: SharedFile) {
  let known = read.get(link)
  if (!known) read.set(link, (known = new Map()))
  const before = known.get(file.path)
  if (before && before.size === file.size && before.modified === file.modified) return Object.assign(file, before)
  try {
    const { text, isCut } = await readFile(link, file.path)
    if (isCut) file.problem = 'Too large'
    else Object.assign(file, { digest: digestOf(text), version: VERSION.exec(text)?.[1] ?? '' })
  } catch (error) {
    if (error instanceof CallError) throw error
    return Object.assign(file, { problem: messageOf(error) })
  }
  known.set(file.path, { ...file })
  return file
}

interface Change {
  entry: ServerEntry
  row: Pick<FileRow, 'id' | 'name'>
  path: string
  expected: string | null
  text: string | null
}

/** Compares a kind of files over a cluster and makes them the same. */
export class FileSync extends ClusterSync<FileRow> {
  /** Files that aren't text, by server. The panel can't copy those. */
  readonly skipped = reactive(new Map<string, number>())
  /** Servers with more files than fit. */
  readonly cut = reactive(new Set<string>())
  /** Whether plugins load again after their config changed. */
  readonly reloads = ref(true)

  constructor(
    cluster: Cluster,
    readonly kind: FileKind
  ) {
    super(cluster, kind, ['files_view'], ['files_edit'])
  }

  private get roots(): SharedPath[] {
    return this.kind === 'files' ? this.cluster.paths : [`${this.kind}:`]
  }

  private isWanted({ name, kind }: FileEntry) {
    return kind === 'text' && !name.endsWith('.part') && (this.kind !== 'plugins' || /\.cs$/i.test(name))
  }

  /** Everything below one shared path. A file is there itself. */
  private async list(entry: ServerEntry, root: SharedPath, into: Map<SharedPath, SharedFile>) {
    const { link } = sessionOf(entry)!
    const id = entry.saved.Id
    const start = toReal(await placesOf(entry, root), root)
    if (start === null) throw new Error(NO_IDENTITY)
    const isPlace = root.endsWith(':')
    // What a file or folder is only shows in the folder around it.
    const folders: { shared: SharedPath; path: string }[] = []
    const take = (found: FileEntry, shared: SharedPath) => {
      if (found.kind === 'folder') folders.push({ shared, path: found.path })
      else if (this.isWanted(found)) into.set(shared, { path: found.path, size: found.size, modified: found.modified, digest: '', problem: found.size > MAX_FILE_SIZE ? 'Too large' : '', version: '' })
      else if (found.kind === 'binary') this.skipped.set(id, (this.skipped.get(id) ?? 0) + 1)
    }
    const open = async (path: string) => {
      try {
        const { entries, isCut } = await listFiles(link, path)
        if (isCut) this.cut.add(id)
        return entries
      } catch (error) {
        if (error instanceof CallError) throw error
        // A folder this server doesn't have is a difference, not a problem.
        return []
      }
    }
    if (isPlace) folders.push({ shared: root, path: start })
    else {
      const self = (await open(folderOfPath(start))).find((x) => x.name === nameOfPath(start))
      if (self) take(self, root)
    }
    for (let i = 0; i < folders.length; i++) {
      if (i >= MAX_FOLDERS || into.size >= MAX_FILES) return void this.cut.add(id)
      for (const found of await open(folders[i].path)) {
        if (this.kind === 'plugins' && found.kind === 'folder' && NOT_PLUGINS.includes(found.name.toLowerCase())) continue
        take(found, joinShared(folders[i].shared, found.name))
      }
    }
  }

  protected async gather(progress: Progress, isOld: () => boolean) {
    this.skipped.clear()
    this.cut.clear()
    const lists = new Map<ServerEntry, Map<SharedPath, SharedFile>>()
    await this.onEach(this.ready.value, async (entry) => {
      const files = new Map<SharedPath, SharedFile>()
      for (const root of this.roots) await this.list(entry, root, files)
      lists.set(entry, files)
    })
    if (isOld()) return null

    const owners = new Map<SharedPath, number>()
    for (const files of lists.values()) for (const id of files.keys()) owners.set(id, (owners.get(id) ?? 0) + 1)
    const toRead = new Map([...lists].map(([entry, files]) => [entry, [...files].filter(([id, file]) => owners.get(id)! > 1 && !file.problem).map(([, file]) => file)]))
    progress.total = [...toRead.values()].reduce((sum, x) => sum + x.length, 0)
    const servers = await this.onEach([...lists.keys()], async (entry) => {
      for (const file of toRead.get(entry)!) {
        if (isOld()) return
        await readShared(sessionOf(entry)!.link, file)
        progress.done++
      }
    })
    if (isOld()) return null

    const rows = [...owners.keys()]
      .map((id): FileRow => {
        const on = new Map(servers.filter((x) => lists.get(x)!.has(id)).map((x) => [x.saved.Id, lists.get(x)!.get(id)!]))
        const inPlace = id.slice(id.indexOf(':') + 1)
        const path = this.kind === 'files' ? ((on.get(this.cluster.main) ?? [...on.values()][0])?.path ?? inPlace) : inPlace
        return { id, name: nameOfPath(path), folder: folderOfPath(path), on }
      })
      .filter((x) => x.on.size > 0)
      .sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name))
    return { rows, servers }
  }

  /** How the file on a server compares to the one on the main server. */
  stateOf(row: FileRow, entry: ServerEntry): FileState {
    const main = this.main.value
    const [from, here] = [main && row.on.get(main.saved.Id), row.on.get(entry.saved.Id)]
    if (here?.problem || (from?.problem && entry !== main)) return 'unreadable'
    if (!from) return here ? 'extra' : 'none'
    if (!here) return 'missing'
    return entry === main || here.digest === from.digest ? 'same' : 'different'
  }

  differs(row: FileRow, entry: ServerEntry) {
    return ['different', 'missing', 'extra'].includes(this.stateOf(row, entry))
  }

  isExtra = (row: FileRow) => !row.on.has(this.main.value?.saved.Id ?? '')

  /** The text of a file on two servers, to look at the difference. */
  async readBoth(row: FileRow, entry: ServerEntry) {
    const textOn = async (x: ServerEntry) => {
      const file = row.on.get(x.saved.Id)
      return file ? (await readFile(sessionOf(x)!.link, file.path)).text : ''
    }
    const [from, here] = await Promise.all([textOn(this.main.value!), textOn(entry)])
    return { from, here }
  }

  /** Makes the picked files on the others like those on the main server. What it doesn't have goes away. */
  sync(rows: FileRow[]) {
    return this.change(async (report, progress) => {
      const main = this.main.value!
      const changes: Change[] = []
      for (const row of rows) {
        const targets = this.targetsOf(row)
        const from = row.on.get(main.saved.Id)
        let text: string | null = null
        try {
          if (from && targets.length) {
            const now = await readFile(sessionOf(main)!.link, from.path)
            if (now.isCut) throw new Error('It got too large to copy.')
            text = now.text
          }
        } catch (error) {
          report.problems.push({ server: main, name: row.name, text: messageOf(error) })
          continue
        }
        for (const entry of targets) {
          const here = row.on.get(entry.saved.Id)
          const path = here?.path ?? toReal(await placesOf(entry, row.id), row.id)
          if (path === null) {
            report.problems.push({ server: entry, name: row.name, text: NO_IDENTITY })
            continue
          }
          // Nobody read those that are only there.
          const expected = here ? here.digest || (await readShared(sessionOf(entry)!.link, here)).digest : null
          changes.push({ entry, row, path, expected, text })
        }
      }
      await this.apply(changes, report, progress)
    })
  }

  private undo(done: Change[]) {
    return this.change(async (report, progress) => {
      const failed = await this.apply(done, report, progress)
      // What didn't work, like on a server that is away, can be tried again.
      report.undo = failed.length ? () => this.undo(failed) : null
    }, true)
  }

  /** Every server gets its changes one after the other, and all servers at the same time. Gives those that didn't work. */
  private async apply(changes: Change[], report: SyncReport, progress: Progress) {
    progress.total = changes.length
    const back: Change[] = []
    const failed: Change[] = []
    const servers = [...new Set(changes.map((x) => x.entry))]
    await Promise.all(
      servers.map(async (entry) => {
        const session = sessionOf(entry)
        const mine = changes.filter((x) => x.entry === entry)
        const done: Change[] = []
        const folders = new Set<string>()
        const before = session?.can('plugins_view') && this.kind !== 'files' ? await session.refreshPlugins().catch(() => null) : null
        const start = Date.now()
        // Its problems are told here, not in a message for each.
        const plugins = this.kind === 'files' ? [] : mine.map((x) => withoutExtension(x.row.name))
        for (const x of plugins) session?.busyPlugins.add(x)
        try {
          for (const change of mine) {
            try {
              if (!session) throw new Error('It isn’t connected anymore.')
              const text = await changeFile(session.link, change, folders)
              back.push({ ...change, text, expected: change.text === null ? null : digestOf(change.text) })
              done.push(change)
              report.done++
              if (change.text === null) report.removed++
            } catch (error) {
              failed.push(change)
              report.problems.push({ server: entry, name: change.row.name, text: messageOf(error) })
            }
            progress.done++
          }
          if (!done.length) return
          report.servers++
          if (progress.done === progress.total) progress.text = 'Waiting for the plugins to load'
          if (session && before) await this.loadPlugins(entry, done, before, start, report)
        } catch (error) {
          report.notes.push({ server: entry, name: '', text: messageOf(error) })
        } finally {
          for (const x of plugins) session?.busyPlugins.delete(x)
        }
      })
    )
    if (back.length) report.undo = () => this.undo(back)
    return failed
  }

  /** Changed plugins compile, and those with a changed config have to load again to read it. */
  private async loadPlugins(entry: ServerEntry, done: Change[], before: PluginList, start: number, report: SyncReport) {
    const session = sessionOf(entry)!
    const names = done.filter((x) => x.text !== null).map((x) => withoutExtension(x.row.name))
    const loadedAs = (name: string) => before.loaded.find((x) => withoutExtension(x.file).toLowerCase() === name.toLowerCase())
    let waiting: string[]
    if (this.kind === 'configs') {
      const plugins = names.map(loadedAs).filter((x) => x !== undefined)
      if (!plugins.length || !this.reloads.value) return
      if (!session.can('plugins_edit')) return void report.notes.push({ server: entry, name: '', text: 'Your account can’t reload plugins there, so they still use the old configs.' })
      start = Date.now()
      for (const plugin of plugins) await sendReload(session, plugin, session.can('console_input'))
      waiting = plugins.map((x) => withoutExtension(x.file))
    } else {
      // Someone unloaded these on purpose, and Carbon leaves them alone.
      waiting = names.filter((x) => loadedAs(x) || !before.unloaded.includes(x))
      for (const name of names) if (!waiting.includes(name)) report.notes.push({ server: entry, name, text: 'It’s copied, and stays unloaded like before.' })
      if (waiting.length && !(await this.watchesPlugins(entry))) {
        if (!session.can('plugins_edit')) return void report.notes.push({ server: entry, name: '', text: 'This server doesn’t load changed plugins by itself, and your account can’t do it there.' })
        for (const name of waiting) loadPlugin(session.link, name)
      }
    }
    for (const [name, outcome] of await settlePlugins(session, waiting, before, start)) {
      if (outcome === 'failed') report.problems.push({ server: entry, name, text: 'It didn’t compile there. Its errors are on that server under Plugins.' })
      if (outcome === 'unknown') report.notes.push({ server: entry, name, text: 'The server didn’t say if it loaded. Look in its console.' })
    }
  }

  /** Whether Carbon loads a plugin by itself when its file changes. It does unless its config says something else. */
  private async watchesPlugins(entry: ServerEntry) {
    try {
      const path = toReal(await placesOf(entry, 'settings:'), 'settings:config.json')!
      const config = JSON.parse((await readFile(sessionOf(entry)!.link, path)).text) as { Watchers?: { ScriptWatchers?: boolean } }
      return config.Watchers?.ScriptWatchers !== false
    } catch {
      return true
    }
  }
}

export const fileSyncOf = (cluster: Cluster, kind: FileKind) => keptSync(cluster, kind, () => new FileSync(cluster, kind))
