/** Sliders have the range people mostly need. Any other number that makes sense can be typed, up to these. */

/** Metres from the middle of the largest map to its corners, and a bit more. Nothing that covers the map has to be larger. */
export const WHOLE_MAP = 4500
/** Metres that are further than any place on a map is from another, or that anything is above it. */
export const FAR = 10_000
/** Metres. Scattered things don't stand closer together than this. */
export const LEAST_ROOM = 0.3
/** How many times as large or as small something can be. */
export const SCALES = { least: 0.01, most: 1000 }
/** Longer than any server keeps its map. */
export const MOST_MINUTES = 100_000

/** Keeps a number in its range. One that was typed can be outside of it: it may stay where it is or come back, but goes no further. */
export const held = (next: number, now: number, least: number, most: number) => Math.min(Math.max(most, now), Math.max(Math.min(least, now), next))
