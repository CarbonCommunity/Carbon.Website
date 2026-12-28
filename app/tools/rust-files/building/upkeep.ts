import type { AssetFile, AssetSource } from '../asset-source'

export interface Ingredient {
  /** Its short name, like "metal.fragments". */
  item: string
  amount: number
}

/** What something in a base needs to not decay. A tool cupboard asks for a share of it every day. */
export interface UpkeepFacts {
  /** Walls around a base have a share of their own. */
  kind: 'building' | 'door' | 'wall'
  /** All of what it costs counts, or less or more of it. */
  times: number
  /** The resources to make one. Empty for building blocks, which go by their material (see blocks.ts). */
  cost: Ingredient[]
}

const CLASS_MONOBEHAVIOUR = 114
const RESOURCES = 3

/** By the script that says so, and the entity it belongs to. */
export async function readUpkeep(db: AssetSource, file: AssetFile, upkeep: any, entity: any): Promise<UpkeepFacts> {
  const kind = upkeep.highWall ? 'wall' : 'canHandOpen' in entity ? 'door' : 'building'
  return { kind, times: Number(upkeep.upkeepMultiplier), cost: await costOf(db, file, entity.repair?.itemTarget) }
}

/** What one of an item takes to be made, without components. */
async function costOf(db: AssetSource, from: AssetFile, pointer: any): Promise<Ingredient[]> {
  const item = pointer && (await db.resolve(from, pointer))
  const owner = item && (await db.resolve(item.file, (await item.file.read(item.info)).m_GameObject))
  for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
    const script = await db.resolve(owner!.file, component)
    if (script?.info.classID !== CLASS_MONOBEHAVIOUR || !(await db.scriptName(script.file, script.info)).endsWith('ItemBlueprint')) continue
    const { ingredients = [], amountToCreate } = await script.file.read(script.info)
    const cost = await Promise.all(ingredients.map(async ({ itemDef, amount }: any) => {
      const needed = await db.resolve(script.file, itemDef)
      const { shortname, category } = needed ? await needed.file.read(needed.info) : {}
      return category === RESOURCES ? { item: shortname, amount: amount / Math.max(1, amountToCreate) } : null
    }))
    return cost.filter((x) => x !== null)
  }
  return []
}
