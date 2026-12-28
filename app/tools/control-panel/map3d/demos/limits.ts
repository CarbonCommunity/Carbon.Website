/** Recording stops by itself at the first of these. */
export const LONGEST = 2 * 60 * 60_000
export const LARGEST = 500 * 2 ** 20

/**
 * What a file may have at most. All far above what recording makes, as files come from anywhere: a small one that is made for it
 * could otherwise unpack to more than the page can take.
 */
export const FILE_LIMITS = {
  file: LARGEST + 64 * 2 ** 20,
  head: 8 * 2 ** 20,
  duration: LONGEST + 10 * 60_000,
  parts: 20_000,
  marks: 5000,
  /** Of one part and of all of them, unpacked. */
  raw: 48 * 2 ** 20,
  allRaw: 10 * LARGEST,
  entries: 200_000,
  /** Of all that is there at the same time. */
  entities: 200_000,
  cells: 100_000,
  looks: 100_000,
}

export const LONGEST_NAME = 80
