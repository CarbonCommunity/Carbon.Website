import type { AssetKey } from './unity/asset-database'
import type { MaterialData } from './unity/material'

/** What there is to know about how the state of an entity changes what its prefab looks like. */
export interface EntityLooks {
  /** The flags of the game that matter, as bits. */
  used: number
  /** Those that go with what the prefab looks like when nobody says anything about its state. Null when it looks like that in none. */
  plain: number | null
  /** What its health sets on fire, if anything. */
  damage: DamageLook[]
}

/** Smoke or fire that shows while there is this much left of a vehicle, or of one of its weak spots: more than `above` and no more than `most`, from 0 to 1. */
export interface DamageLook {
  spot: number | null
  above: number
  most: number
}

/** Which of these show, as bits in their order. */
export function damageBits(looks: DamageLook[], { health, spots }: { health: number; spots: number[] }) {
  return looks.reduce((bits, { spot, above, most }, i) => {
    const left = spot === null ? health : (spots[spot] ?? 1)
    return left > above && left <= most ? bits | (1 << i) : bits
  }, 0)
}

const MARK = '#state='
const DAMAGE = '+'
const DARK = '#dark'

/** The name of a prefab the way an entity with these flags looks, and with these of its `DamageLook`s. Everything that reads the game's files takes it for a prefab of its own. */
export const withState = (path: string, flags: number, damage = 0) => `${path}${MARK}${flags >>> 0}${damage ? DAMAGE + damage : ''}`

export function splitState(path: string): { path: string; flags: number | null; damage: number } {
  const at = path.lastIndexOf(MARK)
  if (at < 0) return { path, flags: null, damage: 0 }
  const [flags, damage = 0] = path.slice(at + MARK.length).split(DAMAGE).map(Number)
  return { path: path.slice(0, at), flags, damage }
}

/** The name of a material that has stopped glowing, as those of lamps do that are off. */
export const withoutGlow = (key: AssetKey): AssetKey => (key.endsWith(DARK) ? key : key + DARK)

export const plainMaterial = (key: AssetKey): AssetKey => (key.endsWith(DARK) ? key.slice(0, -DARK.length) : key)

export function dimmed(material: MaterialData): MaterialData {
  return { ...material, keywords: material.keywords.filter((x) => x !== '_EMISSION'), colors: { ...material.colors, _EmissionColor: [0, 0, 0, 1] } }
}
