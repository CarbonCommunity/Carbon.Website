/** Wallpaper on one side of a block. */
export interface Paper {
  skin: string
  /** Degrees. */
  rotation: number
}

/** How a block looks where it stands, besides its skin. */
export interface BlockLooks {
  /** A bit for each of its parts that shows (see skin-parts.ts). */
  parts: bigint
  /** 0 for none. */
  color: number
  /** On the soft side, and on the hard one. */
  papers: [Paper | null, Paper | null]
}

const MARK = 'block-'
const paperName = (paper: Paper | null) => (paper ? `${paper.skin}.${((Math.round(paper.rotation) % 360) + 360) % 360}` : '')
const paperOf = (text: string): Paper | null => {
  const [skin, rotation] = text.split('.')
  return skin ? { skin, rotation: Number(rotation) } : null
}

/** What stands for all of it where the name of a model has its skin, so a wall with its corners is a model like any other. */
export const blockSkin = ({ parts, color, papers: [soft, hard] }: BlockLooks) => `${MARK}${parts.toString(36)}-${color}-${paperName(soft)}-${paperName(hard)}`

/** Null for the skins that aren't one. */
export function readBlockSkin(id: string): BlockLooks | null {
  if (!id.startsWith(MARK)) return null
  const [parts, color, soft, hard] = id.slice(MARK.length).split('-')
  let mask = 0n
  for (const x of parts) mask = mask * 36n + BigInt(parseInt(x, 36))
  return { parts: mask, color: Number(color), papers: [paperOf(soft), paperOf(hard)] }
}

/** The places of the parts that show. */
export function partsIn(mask: bigint) {
  const out: number[] = []
  for (let i = 0; mask; i++, mask >>= 1n) if (mask & 1n) out.push(i)
  return out
}
