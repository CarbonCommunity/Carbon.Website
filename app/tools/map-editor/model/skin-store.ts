import { computed, ref, shallowReactive, shallowRef } from 'vue'
import type { AssetClient } from '../../rust-files/client'
import { loadHandle, storeHandle, supportsDirectoryPicker } from '../../rust-files/folder'
import { isWindows, needsPlainPicker, setPlainPicker } from '../../rust-files/plain-picker'
import { drawnPicture } from '../../rust-files/render/drawn-picture'
import { filesOf, readSkinList, type Skin, withSkin } from '../../rust-files/skin'
import { desktopApp } from './desktop'

/** Rust's number at Steam, which its skins are in a folder of. */
const RUST = '252490'
const LIST = 'manifest.txt'
/** Where that folder is, from any of the folders around it. */
const WAYS = [[RUST], ['content', RUST], ['workshop', 'content', RUST], ['steamapps', 'workshop', 'content', RUST]]

/** A page of the skins on Steam's Workshop. */
export interface SkinList {
  pages: number
  skins: { id: string; name: string; picture: string }[]
}

/** A file of a skin, null when it isn't there. */
type Read = (id: string, file: string) => Promise<Blob | null>

/** The kinds of the file system's API that browsers have but TypeScript doesn't. */
interface Handle extends FileSystemDirectoryHandle {
  queryPermission?(what: { mode: 'read' }): Promise<PermissionState>
  requestPermission?(what: { mode: 'read' }): Promise<PermissionState>
}

const isMissing = (ex: unknown) => ex instanceof DOMException && (ex.name === 'NotFoundError' || ex.name === 'TypeMismatchError')

function fromFolder(folder: Handle): Read {
  return async (id, file) => {
    try {
      return await (await (await folder.getDirectoryHandle(id)).getFileHandle(file)).getFile()
    } catch (ex) {
      if (isMissing(ex)) return null
      throw ex
    }
  }
}

/** Null when these are of something else. */
function fromFiles(files: Iterable<File>): Read | null {
  const byPath = new Map<string, File>()
  for (const file of files) {
    const [id, name] = file.webkitRelativePath.split('/').slice(-2)
    if (/^\d+$/.test(id) && name) byPath.set(`${id}/${name}`, file)
  }
  return [...byPath.keys()].some((x) => x.endsWith(`/${LIST}`)) ? async (id, file) => byPath.get(`${id}/${file}`) ?? null : null
}

/** The app finds Steam's folders by itself. */
const fromApp: Read = async (id, file) => {
  const response = await fetch(`/skins/${id}/${file}`)
  return response.ok ? response.blob() : null
}

async function skinsIn(picked: Handle): Promise<Handle | null> {
  if (picked.name === RUST) return picked
  for (const way of WAYS) {
    try {
      let folder: FileSystemDirectoryHandle = picked
      for (const name of way) folder = await folder.getDirectoryHandle(name)
      return folder
    } catch (ex) {
      if (!isMissing(ex)) throw ex
    }
  }
  return null
}

const ICON = 'icon.png'
const ICON_SIZE = 80

/** Skins with a number this short are the game's own, as building blocks and some boxes have. Steam has none of them. */
export const isGamesOwn = (id: string) => id.length < 6

/** The skins that things on a map wear: out of the game's files, which have those that were accepted, or out of Steam's folder on this computer. */
export abstract class SkinStore {
  private readonly read = shallowRef<Read | null>(null)
  /** The folder from last time, which the browser wants a click for. */
  readonly kept = shallowRef<Handle | null>(null)
  readonly isOpen = computed(() => !!this.read.value)
  readonly problem = ref('')
  /** The browser's own picker closed without a folder, as it does for anything in Program Files. */
  readonly isRefused = ref(false)
  /** Whether to pick with an <input>, which can open Program Files but not be remembered. */
  readonly isPlain = ref(!supportsDirectoryPicker || (needsPlainPicker('skins') ?? needsPlainPicker('folder') ?? isWindows()))

  /** Every skin that was looked for. Null isn't on this computer. */
  readonly known = shallowReactive(new Map<string, Skin | null>())
  /** Skins on their way onto the map, and how many things each waits for. */
  readonly loading = shallowReactive(new Map<string, number>())
  /** Only the app can have Steam download skins, with a tool of Steam's that it gets the first time. */
  readonly canGet = typeof window !== 'undefined' && !!desktopApp()
  readonly hasTool = ref(false)
  /** Whether the window with Steam's skins is open. */
  readonly isBrowsing = ref(false)
  /** Skins Steam is downloading. */
  readonly getting = shallowReactive(new Set<string>())
  /** Why Steam didn't give a skin. */
  readonly refused = shallowReactive(new Map<string, string>())
  private readonly wanted = new Set<string>()
  private readonly asked = new Set<string>()
  private lastClient: AssetClient | null = null
  /** Goes up when there is another place to look for skins in. What was looked for in the ones before doesn't count. */
  private round = 0

  constructor() {
    void this.wake()
  }

  /** Whether it isn't known yet what some of them look like. */
  get isLooking() {
    for (const id of this.asked) if (!this.known.has(id)) return true
    return false
  }

  /** The game's files, while they are open. */
  private get client() {
    return this.lastClient?.isStopped ? null : this.lastClient
  }

  /** The skins of everything there is now. */
  protected abstract worn(): Iterable<string>

  /** What wears this skin can be drawn with it from here on. */
  protected abstract found(id: string): void

  private async wake() {
    if (typeof window === 'undefined') return
    if (this.canGet) {
      this.hasTool.value = !!(await fetch('/workshop/tool').catch(() => null))?.ok
      return this.open(fromApp)
    }
    const handle = supportsDirectoryPicker ? ((await loadHandle('skins')) as Handle | null) : null
    if (!handle || this.read.value) return
    if ((await handle.queryPermission?.({ mode: 'read' })) === 'granted') this.open(fromFolder(handle))
    else this.kept.value = handle
  }

  private open(read: Read) {
    this.read.value = read
    this.kept.value = null
    this.problem.value = ''
    this.isRefused.value = false
    this.startOver()
  }

  /** Looks again for all that isn't there so far. */
  private startOver() {
    this.round++
    this.asked.clear()
    for (const [id, skin] of [...this.known]) if (!skin) this.known.delete(id)
    for (const id of new Set(this.worn())) this.look(id)
  }

  async pick() {
    this.problem.value = ''
    this.isRefused.value = false
    try {
      const picked: Handle = await (window as any).showDirectoryPicker({ id: 'rust-skins', mode: 'read' })
      const folder = await skinsIn(picked)
      if (!folder) return this.fail(picked.name)
      await storeHandle(folder, 'skins')
      setPlainPicker('skins', (this.isPlain.value = false))
      this.open(fromFolder(folder))
    } catch (ex) {
      if (ex instanceof DOMException && ex.name === 'AbortError') this.isRefused.value = true
      else this.problem.value = ex instanceof Error ? ex.message : String(ex)
    }
  }

  takeFiles(files: FileList) {
    const read = fromFiles(files)
    if (!read) return this.fail(files[0]?.webkitRelativePath.split('/')[0] ?? '')
    if (supportsDirectoryPicker) setPlainPicker('skins', (this.isPlain.value = true))
    this.open(read)
  }

  private fail(name: string) {
    this.problem.value = `“${name}” doesn’t have Rust’s skins.`
  }

  /** Opens the folder from last time. Needs a click. */
  async reopen() {
    const { value: handle } = this.kept
    if (!handle) return
    if ((await handle.requestPermission?.({ mode: 'read' })) === 'granted') this.open(fromFolder(handle))
  }

  /** What is drawn with these skins counts as loading until `work` is done. */
  protected async wait(ids: Iterable<string>, work: Promise<unknown>) {
    const all = [...ids]
    for (const id of all) this.loading.set(id, (this.loading.get(id) ?? 0) + 1)
    await work.catch(() => {})
    for (const id of all) {
      const left = this.loading.get(id)! - 1
      if (left) this.loading.set(id, left)
      else this.loading.delete(id)
    }
  }

  /** Something has this skin, or somebody asks about it. */
  look(id: string) {
    if (isGamesOwn(id) || (!this.client && !this.read.value) || this.asked.has(id) || this.known.get(id)) return
    this.asked.add(id)
    void this.wait([id], this.fetch(id))
  }

  private async fetch(id: string) {
    const { round, client, read: { value: read } } = this
    const get = () => (read ? this.load(read, id).catch(() => null) : null)
    let skin = (await client?.gameSkin(id).catch(() => null))?.skin ?? (await get())
    if (!skin && this.canGet && (this.hasTool.value || this.wanted.has(id)) && (await this.get(id))) skin = await get()
    if (round === this.round) this.take(id, skin)
  }

  private take(id: string, skin: Skin | null) {
    this.known.set(id, skin)
    if (!skin) return
    // Those out of the game's files it has already.
    if (!skin.keys) this.tell(skin)
    this.found(id)
  }

  protected tell(skin: Skin) {
    void this.client?.addSkin(skin).catch(() => {})
  }

  /** Has Steam download a skin. */
  private async get(id: string) {
    this.getting.add(id)
    this.refused.delete(id)
    try {
      const response = await fetch(`/workshop/skins/${id}`, { method: 'POST' })
      if (response.ok) this.hasTool.value = true
      else this.refused.set(id, await response.text())
      return response.ok
    } catch {
      return false
    } finally {
      this.getting.delete(id)
    }
  }

  /** Someone wants this skin, also if it has to be downloaded. */
  want(id: string) {
    this.wanted.add(id)
    if (this.known.get(id) === null) {
      this.known.delete(id)
      this.asked.delete(id)
    }
    this.look(id)
  }

  /** Steam may have downloaded a missing skin since. */
  async lookAgain(id: string) {
    const { value: read } = this.read
    if (!read || this.known.get(id) !== null) return
    const skin = await this.load(read, id).catch(() => null)
    if (skin && read === this.read.value && this.known.get(id) === null) this.take(id, skin)
  }

  private async load(read: Read, id: string): Promise<Skin | null> {
    const list = readSkinList((await (await read(id, LIST))?.text()) ?? '')
    if (!list) return null
    const files = new Map<string, Blob>()
    await Promise.all([...filesOf(list.groups), ICON].map(async (name) => {
      const file = await read(id, name)
      if (file) files.set(name, file)
    }))
    return { id, ...list, files }
  }

  /** Call before anything is drawn out of the game's files. */
  use(client: AssetClient) {
    if (client === this.lastClient) return
    this.lastClient = client
    for (const [id, skin] of [...this.known]) {
      // What was in the files that were open before.
      if (skin?.keys) this.known.delete(id)
      else if (skin) this.tell(skin)
    }
    this.startOver()
  }

  /** The picture of a skin. Null when there is none. */
  async iconOf({ id, keys, files }: Skin): Promise<Blob | null> {
    if (!keys) return files.get(ICON) ?? null
    const picture = await this.client?.picture(`assets/skins/${id}/${ICON}`, ICON_SIZE)
    return picture ? drawnPicture(picture) : null
  }

  /** Whether things can be drawn with it already. */
  isReady(id: string | undefined) {
    return !!id && !!(isGamesOwn(id) ? this.client : this.known.get(id))
  }

  /** What to draw a prefab with that has this skin: itself, for as long as there is no such skin. */
  wear(path: string, id: string | undefined) {
    return this.isReady(id) ? withSkin(path, id!) : path
  }
}
