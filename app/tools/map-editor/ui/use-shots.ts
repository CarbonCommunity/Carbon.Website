import { computed, inject, nextTick } from 'vue'
import { keysOf, type Move } from '../model/camera-path'
import { freeName, type Keyframe, nextId, type Scene, SECONDS, type Shot, type ShowcaseData, type Still, usedOf } from '../model/showcase'
import { showcaseKey } from '../model/showcase-host'
import { type Folder, groupsOf, inOrder, moveFolder, moveTo, withoutFolder } from '../model/showcase-folders'
import { useShowcase } from './use-showcase'

export type Item = Shot | Scene

/** "Bay 2" for a copy of "Bay", and "Bay 3" for one of that. */
function copyName(list: { name: string }[], name: string) {
  const word = name.replace(/ \d+$/, '').slice(0, 55)
  let number = 2
  while (list.some((x) => x.name === `${word} ${number}`)) number++
  return `${word} ${number}`
}

/** What can be done with the shots, or with the scenes: whichever are shown. For the strip below the map and the panel beside it. */
export function useShots() {
  const { showcase, view, studio } = inject(showcaseKey)!
  const own = useShowcase()
  const { data, set } = own

  const shot = computed(() => data.value.shots.find((x) => x.id === showcase.shot) ?? null)
  const scene = computed(() => data.value.scenes.find((x) => x.id === showcase.scene) ?? null)
  const items = computed<Item[]>(() => (showcase.isVideo ? data.value.scenes : data.value.shots))
  const folders = computed(() => (showcase.isVideo ? data.value.sceneFolders : data.value.shotFolders))
  const groups = computed(() => groupsOf(items.value, folders.value))
  /** The one whose settings the panel shows. */
  const current = computed<Item | null>(() => (showcase.isVideo ? scene.value : shot.value))
  /** That one, and others that were picked with it. */
  const picks = computed<ReadonlySet<number>>(() => {
    const { value: main } = current
    if (!main) return new Set()
    return showcase.marked.has(main.id) ? new Set(items.value.filter((x) => showcase.marked.has(x.id)).map((x) => x.id)) : new Set([main.id])
  })
  const word = (count = 1) => (showcase.isVideo ? (count === 1 ? 'scene' : 'scenes') : count === 1 ? 'shot' : 'shots')

  function setItems(name: string, next: Item[], nextFolders = folders.value, series = '') {
    const sorted = inOrder(next, nextFolders)
    set(name, (showcase.isVideo ? { scenes: sorted, sceneFolders: nextFolders } : { shots: sorted, shotFolders: nextFolders }) as Partial<ShowcaseData>, series)
  }
  /** Changes the one the panel shows. */
  const change = (what: Partial<Shot> & Partial<Scene>, series = '') => {
    const { value: main } = current
    if (main) setItems(`Change ${word()}`, items.value.map((x) => (x.id === main.id ? { ...x, ...what } : x)), folders.value, series && `${series}-${word()}-${main.id}`)
  }

  // ---------- Picking ----------

  function setCurrent(id: number | null) {
    // Whoever picks one wants its settings.
    showcase.tab = 'item'
    if (showcase.isVideo) {
      if (showcase.scene !== id) showcase.key = 0
      showcase.scene = id
    } else showcase.shot = id
  }

  function show(isVideo: boolean) {
    studio.value?.stop()
    showcase.isVideo = isVideo
    showcase.marked = new Set()
  }

  function go(x: Item) {
    if (!('keys' in x)) return studio.value?.go(x, x)
    const key = x.keys[showcase.scene === x.id ? showcase.key : 0]
    if (key) studio.value?.go(key, x)
  }

  /** Alone, or with Ctrl one more or less, or with Shift all up to it. Only the first moves the camera. */
  function pick(x: Item, event?: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, seen = items.value) {
    const { value: main } = current
    if (main && event?.shiftKey) {
      const [from, to] = [main, x].map((one) => seen.findIndex((y) => y.id === one.id))
      if (from >= 0 && to >= 0) return void (showcase.marked = new Set([main.id, ...seen.slice(Math.min(from, to), Math.max(from, to) + 1).map((y) => y.id)]))
    }
    if (main && (event?.ctrlKey || event?.metaKey)) {
      const next = new Set(picks.value)
      if (!next.delete(x.id)) next.add(x.id)
      if (!next.has(main.id)) setCurrent(next.values().next().value ?? null)
      return void (showcase.marked = next)
    }
    showcase.marked = new Set([x.id])
    if (showcase.isVideo) showcase.key = 0
    setCurrent(x.id)
    go(x)
  }

  // ---------- New ones ----------

  /** The camera as it is, with a small picture of that. */
  async function viewNow(): Promise<Keyframe | null> {
    const { value: camera } = studio
    if (!camera) return null
    camera.stop()
    const { here } = camera
    return { ...here, thumb: await camera.snap() }
  }
  /** Keeps the moment everything stands still at, if it does. */
  const stillHere = (): { still?: Still } => ({ still: showcase.still ?? undefined })
  /** What is new looks like the frame does now. */
  const lookHere = () => ({ ...(current.value?.look && { look: current.value.look }), ...(current.value?.mark && { mark: current.value.mark }) })

  function add(item: Item) {
    setItems(`Add ${word()}`, [...items.value, item])
    showcase.marked = new Set([item.id])
    setCurrent(item.id)
  }
  /** Beside the one that is picked, unless a folder is asked for. */
  const inFolder = (folder = current.value?.folder ?? null) => (folder === null ? {} : { folder })

  async function keepShot(folder?: number | null) {
    const { hour, weather } = view
    const here = await viewNow()
    if (!here || showcase.isVideo) return
    add({ ...here, id: nextId(items.value), hour, weather, name: freeName(items.value, 'Shot'), ...inFolder(folder), ...stillHere(), ...lookHere() })
  }

  /** With a move, or without one: then the other keyframes are added by hand. */
  async function addScene(move: { id: Move; name: string } | null, folder?: number | null) {
    const { value: camera } = studio
    const { hour, weather } = view
    const here = await viewNow()
    if (!camera || !here || !showcase.isVideo) return
    // Only the one that is this view itself has a picture of it.
    const keys = move ? keysOf(move.id, here, camera.heightAt).map((x) => ({ ...x, thumb: x.position.every((v, i) => Math.abs(v - here.position[i]) < 0.01) && move.id !== 'pan' ? here.thumb : '' })) : [here]
    const name = !move ? freeName(items.value, 'Scene') : items.value.some((x) => x.name === move.name) ? copyName(items.value, move.name) : move.name
    add({ id: nextId(items.value), name, hour, weather, seconds: SECONDS.usual, isEased: true, keys, ...inFolder(folder), ...stillHere(), ...lookHere() })
    if (!move) return
    // Another tab in the panel stops what plays.
    await nextTick()
    play([scene.value!])
  }

  /** The shot, or the keyframe that is picked, becomes what the frame shows now. */
  async function setToView() {
    const { hour, weather } = view
    const { value: main } = current
    const here = await viewNow()
    if (!here || !main || current.value?.id !== main.id) return
    change({ hour, weather, ...stillHere(), ...('keys' in main ? { keys: main.keys.map((x, i) => (i === showcase.key ? here : x)) } : here) })
  }

  /** Saved at once as long as the camera is still there. Elsewhere it is only for the view. */
  function setLens(lens: { fov?: number; roll?: number }) {
    const { value: main } = current
    const isThere = !showcase.isAway && !showcase.isPlaying
    Object.assign(showcase, lens)
    if (!main || !isThere) return
    change('keys' in main ? { keys: main.keys.map((x, i) => (i === showcase.key ? { ...x, ...lens } : x)) } : lens, 'sky')
    showcase.stale++
  }

  /** After the keyframe that is picked. */
  async function addKey() {
    const here = await viewNow()
    if (!here || !scene.value) return
    const at = Math.min(showcase.key + 1, scene.value.keys.length)
    change({ keys: scene.value.keys.toSpliced(at, 0, here) })
    showcase.key = at
  }
  function removeKey() {
    if (!scene.value) return
    change({ keys: scene.value.keys.toSpliced(showcase.key, 1) })
    showcase.key = Math.max(0, showcase.key - 1)
  }

  // ---------- Keeping them in order ----------

  const rename = (id: number, name: string) => {
    const next = name.trim().slice(0, 60)
    if (next && items.value.find((x) => x.id === id)?.name !== next) setItems(`Rename ${word()}`, items.value.map((x) => (x.id === id ? { ...x, name: next } : x)))
  }

  function duplicate(ids: ReadonlySet<number>) {
    const next = [...items.value]
    const added: number[] = []
    for (const x of items.value) {
      if (!ids.has(x.id)) continue
      const copy = { ...x, id: nextId(next), name: copyName(next, x.name) }
      next.splice(next.indexOf(x) + 1, 0, copy)
      added.push(copy.id)
    }
    if (!added.length) return
    setItems(`Duplicate ${word(added.length)}`, next)
    showcase.marked = new Set(added)
    setCurrent(added[0])
  }

  const remove = (ids: ReadonlySet<number>) => ids.size && setItems(`Delete ${word(ids.size)}`, items.value.filter((x) => !ids.has(x.id)))

  function toFolder(ids: ReadonlySet<number>, folder: number | null, before: number | null = null) {
    const next = moveTo(items.value, folders.value, ids, folder, before)
    // Let go where it was.
    if (next.every((x, i) => x.id === items.value[i].id && x.folder === items.value[i].folder)) return
    setItems(`Move ${word(ids.size)}`, next)
  }

  /** Gives its number, so its name can be typed right away. */
  function addFolder(ids: ReadonlySet<number> = new Set()) {
    const folder: Folder = { id: nextId(folders.value), name: freeName(folders.value, 'Folder') }
    const next = [...folders.value, folder]
    setItems('Add folder', moveTo(items.value, next, ids, folder.id), next)
    return folder.id
  }
  function renameFolder(id: number, name: string) {
    const next = name.trim().slice(0, 60)
    if (next && folders.value.find((x) => x.id === id)?.name !== next) setItems('Rename folder', items.value, folders.value.map((x) => (x.id === id ? { ...x, name: next } : x)))
  }
  function orderFolder(id: number, before: number | null) {
    const next = moveFolder(folders.value, id, before)
    if (next.some((x, i) => x !== folders.value[i])) setItems('Move folder', items.value, next)
  }
  function removeFolder(id: number, withItems: boolean) {
    const rest = folders.value.filter((x) => x.id !== id)
    if (withItems) setItems(`Delete folder and ${word(2)}`, items.value.filter((x) => x.folder !== id), rest)
    else setItems('Delete folder', withoutFolder(items.value, folders.value, id), rest)
  }

  /** Whether scenes are in the video. */
  function switchScenes(ids: ReadonlySet<number>, isUsed: boolean) {
    const next = data.value.scenes.map(({ isOff, ...x }) => ((ids.has(x.id) ? isUsed : !isOff) ? x : { ...x, isOff: true }))
    setItems(isUsed ? 'Put into the video' : 'Leave out of the video', next)
  }

  // ---------- Watching and making them ----------

  const used = computed(() => usedOf(data.value.scenes))
  /** Some of the scenes, or the whole video with its outro. */
  function play(scenes: Scene[] | null = null) {
    if (scenes) return studio.value?.play(scenes, data.value.look, data.value.video.join)
    const { video, outro, look } = data.value
    studio.value?.play(used.value, look, video.join, outro.isOn ? outro.seconds : 0)
  }

  /** Only of these, or all. The name is for the file of a video. */
  function make(some: Item[] | null = null, name?: string) {
    if (!showcase.isVideo) return void (showcase.job = { kind: 'pictures', shots: (some ?? data.value.shots) as Shot[] })
    showcase.job = { kind: 'video', scenes: (some ?? used.value) as Scene[], name }
  }

  return { ...own, shot, scene, items, folders, groups, current, picks, used, word, change, show, go, pick, viewNow, keepShot, addScene, setToView, setLens, addKey, removeKey, rename, duplicate, remove, toFolder, addFolder, renameFolder, orderFolder, removeFolder, switchScenes, play, make }
}
