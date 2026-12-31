import { computed, type ShallowRef } from 'vue'
import type { MapDocument } from './document'
import { freshShowcase, lastBrand, rememberBrand } from './last-brand'
import { logoIn, showcaseIn, type ShowcaseData } from './showcase'
import type { ShowcaseShelf } from './showcase-host'

/** The shots, scenes and the rest of the open map. They are a part of it, so every change can be undone and is saved with it. */
export function mapShelf(document: ShallowRef<MapDocument | null>): ShowcaseShelf {
  const items = computed(() => {
    void document.value?.revision.value
    const all = document.value?.logic.values() ?? []
    return [...all]
  })
  const item = computed(() => showcaseIn(items.value))
  const data = computed<ShowcaseData>(() => {
    // Somebody with an older page may have made it, and theirs has no folders.
    return item.value ? { ...item.value, shotFolders: item.value.shotFolders ?? [], sceneFolders: item.value.sceneFolders ?? [] } : freshShowcase()
  })
  const logoItem = computed(() => logoIn(items.value))
  const logo = computed(() => (item.value || logoItem.value ? logoItem.value?.picture ?? null : lastBrand.value?.logo ?? null))

  const remember = () => rememberBrand({ mark: data.value.mark, outro: data.value.outro, logo: logo.value })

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

  return { data, logo, name: computed(() => document.value?.name.value ?? ''), key: computed(() => String(document.value?.id ?? '')), set, setLogo }
}
