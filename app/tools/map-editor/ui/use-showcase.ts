import { computed, inject } from 'vue'
import { stageMemory, MUCH_MEMORY } from '../../control-panel/map3d/render/memory-budget'
import { askBrand } from '../model/last-brand'
import { type RenderQuality, showcaseKey, type ShowcaseState } from '../model/showcase-host'
import { keep, kept } from '../model/storage'

const QUALITY_KEY = 'showcase-quality'

export const QUALITIES: { id: RenderQuality; name: string; about: string }[] = [
  { id: 'low', name: 'Low', about: 'The fastest, and takes the least memory. Things far away are simpler, and textures smaller, but nothing is a flat picture.' },
  { id: 'medium', name: 'Medium', about: 'Takes as much memory as the editor does. Good for most computers.' },
  { id: 'high', name: 'High', about: 'The finest models of the game, also far away, with textures as sharp as they show. Takes a lot of memory, and longer.' },
]

/** The shots, scenes and the rest, and which of them is worked on. */
export function useShowcase() {
  const { showcase, shelf } = inject(showcaseKey)!
  askBrand()
  const { data, logo, name, set, setLogo } = shelf

  /** The shot or scene that is worked on. */
  const current = computed(() => (showcase.isVideo ? data.value.scenes.find((x) => x.id === showcase.scene) : data.value.shots.find((x) => x.id === showcase.shot)) ?? null)
  /** The one whose look and watermark the frame shows. Null for those of all. */
  const owner = computed(() => (showcase.tab === 'all' ? null : current.value))

  function setQuality(quality: RenderQuality) {
    showcase.quality = quality
    void keep(QUALITY_KEY, quality).catch(() => {})
  }

  return { data, logo, name, owner, set, setLogo, setQuality }
}

/** The quality this computer was set to, or one that fits it. */
export async function askQuality(showcase: ShowcaseState) {
  showcase.quality = stageMemory() >= MUCH_MEMORY ? 'high' : 'medium'
  const own = await kept<RenderQuality>(QUALITY_KEY).catch(() => null)
  if (QUALITIES.some((x) => x.id === own)) showcase.quality = own!
}
