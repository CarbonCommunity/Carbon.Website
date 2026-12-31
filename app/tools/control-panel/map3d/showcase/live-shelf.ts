import { computed, type Ref, shallowReactive } from 'vue'
import { freshShowcase, lastBrand } from '../../../map-editor/model/last-brand'
import { readShots, type Shots, SHOTS_ENDING, withShots, writeShots } from '../../../map-editor/model/shots-file'
import type { ShowcaseData } from '../../../map-editor/model/showcase'
import type { ShowcaseShelf, ShowcaseState } from '../../../map-editor/model/showcase-host'
import { messageOf, toast } from '../../toasts'

const fileName = (map: string) => `${map.replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '') || 'map'}${SHOTS_ENDING}`
/** So many changes can be undone. */
const MOST_STEPS = 200

interface Kept {
  /** Null while nothing was changed. */
  now: Shots | null
  before: (Shots | null)[]
  after: (Shots | null)[]
  /** What the last change belongs to, so more of the same is one step. */
  series: string
  /** What was in the last file. */
  saved: Shots | null
}

/** By server and map. They are only in this page: nothing of them goes to the server or into what the browser keeps. */
const kept = new Map<string, Kept>()

/** Whether there are shots or scenes that no file has. */
export const hasUnsavedShots = () => [...kept.values()].some(({ now, saved }) => now && now !== saved && now.data.shots.length + now.data.scenes.length > 0)

if (typeof window !== 'undefined') {
  addEventListener('beforeunload', (event) => {
    if (hasUnsavedShots()) event.preventDefault()
  })
}

/** The shots and scenes of the map that is shown. */
export function useLiveShelf({ showcase, key, world, name }: { showcase: ShowcaseState; /** Of the server and its map. */ key: Ref<string>; /** Of the map, wherever it is. */ world: Ref<string>; name: Ref<string> }) {
  const own = computed(() => {
    let it = kept.get(key.value)
    if (!it) kept.set(key.value, (it = shallowReactive({ now: null, before: [], after: [], series: '', saved: null })))
    return it
  })
  const now = computed<Shots>(() => own.value.now ?? { data: freshShowcase(), logo: lastBrand.value?.logo ?? null })

  function put(next: Shots, series = '') {
    const { value: it } = own
    if (!series || series !== it.series) it.before = [...it.before, it.now].slice(-MOST_STEPS)
    it.after = []
    it.series = series
    it.now = next
  }

  function step(from: 'before' | 'after', to: 'before' | 'after') {
    const { value: it } = own
    if (!it[from].length) return
    it[to] = [...it[to], it.now]
    it.now = it[from].at(-1)!
    it[from] = it[from].slice(0, -1)
    it.series = ''
  }

  function save() {
    const { value: shots } = now
    const url = URL.createObjectURL(writeShots(shots, name.value, world.value))
    Object.assign(document.createElement('a'), { href: url, download: fileName(name.value) }).click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    own.value.saved = own.value.now
  }

  async function open(file: File) {
    const { value: it } = key
    try {
      const { world: from, ...more } = await readShots(file)
      const { shots, scenes } = more.data
      if (key.value !== it) return
      if (!shots.length && !scenes.length) return toast('info', 'There are no shots or scenes in this file.')
      const isFirst = !now.value.data.shots.length && !now.value.data.scenes.length
      put(withShots(now.value, more))
      // It is in a file already.
      if (isFirst) own.value.saved = own.value.now
      if (!(showcase.isVideo ? scenes : shots).length) showcase.isVideo = !showcase.isVideo
      if (from !== world.value) toast('info', 'These shots are from another map, so there may be something else in them here.')
    } catch (error) {
      toast('bad', messageOf(error))
    }
  }

  const shelf: ShowcaseShelf = {
    data: computed(() => now.value.data),
    logo: computed(() => now.value.logo),
    name,
    key,
    set: (_, change: Partial<ShowcaseData>, series) => put({ ...now.value, data: { ...now.value.data, ...change } }, series),
    setLogo: (logo) => put({ ...now.value, logo }),
    files: { save, open: (file) => void open(file), ending: SHOTS_ENDING },
  }
  return { shelf, undo: () => step('before', 'after'), redo: () => step('after', 'before') }
}
