import type { MemoryUse } from './prop-loader'

/** How far all of the map is, for the people who wait for it. */
export interface WaitProgress {
  /** 0 to 1. */
  part: number
  /** Since it began (s). */
  seconds: number
  /** What the ground, roads and grass look like is known. */
  hasGround: boolean
  /** Where everything stands is known. */
  isPlaced: boolean
  /** Different prefabs, and those of which it is known what they are made of. */
  kinds: { done: number; total: number }
  /** The map in pieces, however far away. */
  pieces: { done: number; total: number }
  hasPieces: boolean
  /** Pieces still to come around the camera, after those. */
  near: number
  hasNear: boolean
  /** What only the server knows. Null where nobody asks it. */
  server: 'asking' | 'late' | 'here' | null
  /** Places that are looked at before anyone sees them. */
  places: { done: number; total: number } | null
  models: number
  materials: number
  textures: number
  memory: MemoryUse
  /** The prefab that came in last. */
  latest: string
}
