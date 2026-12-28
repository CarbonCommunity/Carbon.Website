import { computed, inject, shallowRef } from 'vue'
import { stageMemory, MUCH_MEMORY } from '../../control-panel/map3d/render/memory-budget'
import { type Editor, editorKey, type RenderQuality } from '../editor'
import { isPicture } from '../model/logic'
import { logoIn, newShowcase, readBrand, showcaseIn, type ShowcaseData } from '../model/showcase'
import { keep, kept } from '../model/storage'

const KEY = 'showcase-brand'
const QUALITY_KEY = 'showcase-quality'

export const QUALITIES: { id: RenderQuality; name: string; about: string }[] = [
  { id: 'low', name: 'Low', about: 'The fastest, and takes the least memory. Things far away are simpler, and textures smaller, but nothing is a flat picture.' },
  { id: 'medium', name: 'Medium', about: 'Takes as much memory as the editor does. Good for most computers.' },
  { id: 'high', name: 'High', about: 'The finest models of the game, also far away, with textures as sharp as they show. Takes a lot of memory, and longer.' },
]

/** The watermark, outro and logo somebody had last, for their next map. */
const lastBrand = shallowRef<(Pick<ShowcaseData, 'mark' | 'outro'> & { logo: string | null }) | null>(null)
let isAsked = false

function askBrand() {
  if (isAsked) return
  isAsked = true
  kept<{ logo?: string }>(KEY).then((x) => {
    if (x && !lastBrand.value) lastBrand.value = { ...readBrand(x), logo: isPicture(x.logo) ? x.logo : null }
  }).catch(() => {})
}

/** The shots, scenes and the rest of the open map. They are a part of it, so every change can be undone and is saved with it. */
export function useShowcase() {
  const { document, showcase } = inject(editorKey)!
  askBrand()
  const items = computed(() => {
    void document.value?.revision.value
    const all = document.value?.logic.values() ?? []
    return [...all]
  })
  const item = computed(() => showcaseIn(items.value))
  const data = computed<ShowcaseData>(() => {
    // Somebody with an older page may have made it, and theirs has no folders.
    if (item.value) return { ...item.value, shotFolders: item.value.shotFolders ?? [], sceneFolders: item.value.sceneFolders ?? [] }
    const { mark, outro } = lastBrand.value ?? newShowcase()
    // The title is about the last map.
    return { ...newShowcase(), mark, outro: { ...outro, title: '' } }
  })
  const logoItem = computed(() => logoIn(items.value))
  const logo = computed(() => (item.value || logoItem.value ? logoItem.value?.picture ?? null : lastBrand.value?.logo ?? null))
  const name = computed(() => document.value?.name.value ?? '')

  /** The shot or scene that is worked on. */
  const current = computed(() => (showcase.isVideo ? data.value.scenes.find((x) => x.id === showcase.scene) : data.value.shots.find((x) => x.id === showcase.shot)) ?? null)
  /** The one whose look and watermark the frame shows. Null for those of all. */
  const owner = computed(() => (showcase.tab === 'all' ? null : current.value))

  function remember() {
    lastBrand.value = { mark: data.value.mark, outro: data.value.outro, logo: logo.value }
    void keep(KEY, JSON.parse(JSON.stringify(lastBrand.value))).catch(() => {})
  }

  /** Changes by the same series are one step to undo. */
  function set(name: string, change: Partial<ShowcaseData>, series = '') {
    const map = document.value!
    const { value: picture } = logo
    map.edit(name, () => {
      // What was taken over from the last map becomes a part of this one.
      const isNewLogo = !item.value && !logoItem.value && picture
      map.change('logic', [{ ...data.value, key: item.value?.key ?? map.nextKey(), kind: 'showcase', ...change }, ...(isNewLogo ? [{ key: map.nextKey(), kind: 'logo' as const, picture }] : [])])
    }, series && `showcase-${series}`)
    if (change.mark || change.outro) remember()
  }

  function setLogo(picture: string | null) {
    const map = document.value!
    const old = logoItem.value
    map.edit(picture ? 'Set the logo' : 'Remove the logo', () => {
      if (!item.value) map.change('logic', [{ ...data.value, key: map.nextKey(), kind: 'showcase' }])
      map.change('logic', picture ? [{ key: old?.key ?? map.nextKey(), kind: 'logo', picture }] : [], !picture && old ? [old.key] : [])
    })
    remember()
  }

  function setQuality(quality: RenderQuality) {
    showcase.quality = quality
    void keep(QUALITY_KEY, quality).catch(() => {})
  }

  return { data, logo, name, owner, set, setLogo, setQuality }
}

/** The quality this computer was set to, or one that fits it. */
export async function askQuality({ showcase }: Editor) {
  showcase.quality = stageMemory() >= MUCH_MEMORY ? 'high' : 'medium'
  const own = await kept<RenderQuality>(QUALITY_KEY).catch(() => null)
  if (QUALITIES.some((x) => x.id === own)) showcase.quality = own!
}
