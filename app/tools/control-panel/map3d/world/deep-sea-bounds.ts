import type { Monument } from './map-data'

/** Where the game has the deep sea, whatever the size of the map: far off to the west (DeepSeaManager.DeepSeaBounds). */
export const DEEP_SEA = {
  x: -5900,
  z: 0,
  /** Metres, like all of these. */
  size: 4000,
  /** Its flat floor, from the surface. */
  floor: -50,
  /** Radiation begins this far inside its edges. */
  border: 250,
}

export const isInDeepSea = (x: number, z: number) => Math.abs(x - DEEP_SEA.x) <= DEEP_SEA.size / 2 && Math.abs(z - DEEP_SEA.z) <= DEEP_SEA.size / 2

export type DeepSeaKind = 'island' | 'city' | 'ship' | 'entrance' | 'exit'

export interface DeepSeaPlace extends Monument {
  netId: string
  kind: DeepSeaKind
  /** Degrees, clockwise from above. */
  yaw: number
}
