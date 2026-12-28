import { type Component } from 'vue'
import { Box, Boxes, Building2, Flag, Landmark, Lamp, Mountain, PackageOpen, TreePine, Zap } from '@lucide/vue'

export interface Kind {
  id: string
  name: string
  icon: Component
  category: string
  has: (path: string) => boolean
}

/** Rooms and marks that nobody sees. */
export const VOLUMES = /volumes_and_triggers|monument_marker|prevent_building|safezone/

/** What a prefab is for, by where the game keeps it. */
export const KINDS: Kind[] = [
  { id: 'all', name: 'Everything', icon: Boxes, category: 'Decor', has: () => true },
  { id: 'monuments', name: 'Monuments', icon: Landmark, category: 'Monument', has: (x) => /\/autospawn\/monument\//.test(x) },
  { id: 'buildings', name: 'Buildings', icon: Building2, category: 'Decor', has: (x) => /\/(building|structures?|compound|bunker|modding\/.*(building|wall|floor))/.test(x) },
  { id: 'rocks', name: 'Rocks and cliffs', icon: Mountain, category: 'Decor', has: (x) => /(rock|cliff|boulder|formation)/.test(x) },
  { id: 'trees', name: 'Trees and plants', icon: TreePine, category: 'Decor', has: (x) => /(\/trees?\/|\/plants?\/|bush|\/resource\/.*(tree|log)|v3_[a-z]+_(forest|field|beach))/.test(x) },
  { id: 'deployables', name: 'Deployables', icon: Lamp, category: 'Decor', has: (x) => /\.deployed\.prefab$|\/deployable\//.test(x) },
  { id: 'electricity', name: 'Electricity', icon: Zap, category: 'Decor', has: (x) => /\/(playerioents|io)\/|electric/.test(x) },
  { id: 'loot', name: 'Loot and spawns', icon: PackageOpen, category: 'Decor', has: (x) => /(crate|barrel|loot|spawner|spawn_group)/.test(x) },
  { id: 'volumes', name: 'Volumes and markers', icon: Flag, category: 'Decor', has: (x) => VOLUMES.test(x) },
]
/** What none of them fits. */
export const OTHER: Kind = { id: 'other', name: 'Other things', icon: Box, category: 'Decor', has: () => true }

const NAMED = KINDS.slice(1)
const known = new Map<string, Kind>()

/** The first one that fits says what it is mostly. */
export function kindOf(path: string) {
  let kind = known.get(path)
  if (!kind) known.set(path, (kind = NAMED.find((x) => x.has(path)) ?? OTHER))
  return kind
}

const KEPT = 'map-editor-prefab-kind'

/** The kind that was looked at last. At first it is what players put down: everybody knows those. */
export function keptKind() {
  let kept: string | null = null
  try {
    kept = localStorage.getItem(KEPT)
  } catch {
    // Private windows may not keep anything.
  }
  // Once it was kept by its name.
  return Math.max(0, KINDS.findIndex((x) => x.id === (kept ?? 'deployables') || x.name === kept))
}

export function keepKind(index: number) {
  try {
    localStorage.setItem(KEPT, KINDS[index].id)
  } catch {
    // Then it starts with the same one next time.
  }
}

/** What never belongs on a map. */
const USELESS = /^assets\/(content\/ui|bundled\/prefabs\/ui|bundled\/prefabs\/fx|content\/effects|prefabs\/(clothing|weapons?|player|misc\/.*viewmodel))|\.(viewmodel|worldmodel|item|guide|skinnable|gib)s?\.prefab$|_gibs?\.prefab$|\/fx\/|\/effects\//
export const isUseful = (path: string) => !USELESS.test(path)

/** How the map file calls what a prefab is. */
export const categoryOf = (path: string) => (KINDS[1].has(path) ? 'Monument' : /monument_marker/.test(path) ? 'New place' : 'Decor')
