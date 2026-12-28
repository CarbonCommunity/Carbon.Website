import type { Ingredient, UpkeepFacts } from '../../rust-files/building/upkeep'

/** The first blocks of a base cost this share of what they are made of every day, the next ones more. As servers have it unless they change it. */
const SHARES: [blocks: number, share: number][] = [[15, 0.1], [50, 0.15], [125, 0.2], [Infinity, 0.333]]
/** What walls and gates around a base cost, however many blocks it has. */
const WALL_SHARE = 0.2

/** What a tool cupboard asks for to keep a base for a day. */
export interface Upkeep {
  items: Ingredient[]
  blocks: number
  /** Of what the base is made of, from 0 to 1. */
  share: number
}

/** On average, so all of a base has the same. */
export function shareOf(blocks: number) {
  if (!blocks) return SHARES[0][1]
  let left = blocks
  let sum = 0
  for (const [most, share] of SHARES) {
    const here = Math.min(left, most)
    left -= here
    sum += here * share
  }
  return sum / blocks
}

/** `cost` is what a part is made of, when it has a material of its own. */
export function upkeepOf(parts: { upkeep: UpkeepFacts; cost?: Ingredient[] }[]): Upkeep {
  const blocks = parts.filter((x) => x.cost).length
  const share = shareOf(blocks)
  const items = new Map<string, number>()
  for (const { upkeep, cost = upkeep.cost } of parts) {
    for (const { item, amount } of cost) items.set(item, (items.get(item) ?? 0) + amount * upkeep.times * (upkeep.kind === 'wall' ? WALL_SHARE : share))
  }
  return { items: [...items].map(([item, amount]) => ({ item, amount })), blocks, share }
}
