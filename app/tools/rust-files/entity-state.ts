import type { AssetKey } from './unity/asset-database'
import type { MaterialData } from './unity/material'

/** What there is to know about how the state of an entity changes what its prefab looks like. */
export interface EntityLooks {
  /** The flags of the game that matter, as bits. */
  used: number
  /** Those that go with what the prefab looks like when nobody says anything about its state. Null when it looks like that in none. */
  plain: number | null
}

const MARK = '#state='
const DARK = '#dark'

/** The name of a prefab the way an entity with these flags looks. Everything that reads the game's files takes it for a prefab of its own. */
export const withState = (path: string, flags: number) => `${path}${MARK}${flags >>> 0}`

export function splitState(path: string): { path: string; flags: number | null } {
  const at = path.lastIndexOf(MARK)
  return at < 0 ? { path, flags: null } : { path: path.slice(0, at), flags: Number(path.slice(at + MARK.length)) }
}

/** The name of a material that has stopped glowing, as those of lamps do that are off. */
export const withoutGlow = (key: AssetKey): AssetKey => (key.endsWith(DARK) ? key : key + DARK)

export const plainMaterial = (key: AssetKey): AssetKey => (key.endsWith(DARK) ? key.slice(0, -DARK.length) : key)

export function dimmed(material: MaterialData): MaterialData {
  return { ...material, keywords: material.keywords.filter((x) => x !== '_EMISSION'), colors: { ...material.colors, _EmissionColor: [0, 0, 0, 1] } }
}
