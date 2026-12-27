import type { AssetFile, AssetSource } from './asset-source'

/** What the game itself puts in crates and machines, by the numbers items have. */
export interface GameOrder {
  item: number
  amount: number
  blueprint: boolean
  currency: number
  price: number
  /** Sales until it is sold out, and how many of them come back every so many seconds. */
  stock: number
  refill: number
  delay: number
}

export interface GameLoot {
  /** How many different things are in one, about. */
  min: number
  max: number
  /** The likeliest first. The weights add up to 100. */
  items: { item: number; min: number; max: number; weight: number; blueprint: boolean }[]
}

export interface Stock {
  orders?: GameOrder[]
  loot?: GameLoot
}

/** As many as a machine of the game fills up to by itself. */
const FULL = 10
const SCRAP = -932201673
/** Lists of loot are made of others. None goes this deep. */
const MOST_DEPTH = 12

/** `data` is the script of a crate or a machine. Undefined when it is neither, or has nothing. */
export async function readStock(db: AssetSource, file: AssetFile, data: any): Promise<Stock | undefined> {
  const items = new Map<string, Promise<{ id: number; isBlueprint: boolean } | null>>()
  const itemOf = (from: AssetFile, ref: any) => {
    const key = `${from.name}|${ref?.m_FileID}|${ref?.m_PathID}`
    let item = items.get(key)
    if (!item) {
      item = db.resolve(from, ref).then(async (found) => {
        const { itemid, spawnAsBlueprint } = found ? await found.file.read(found.info) : {}
        return typeof itemid === 'number' ? { id: itemid, isBlueprint: !!spawnAsBlueprint } : null
      })
      items.set(key, item)
    }
    return item
  }

  if ('vendingOrders' in data) {
    const found = await db.resolve(file, data.vendingOrders)
    if (!found) return undefined
    const orders: GameOrder[] = []
    for (const x of (await found.file.read(found.info)).orders ?? []) {
      const [sells, paid] = await Promise.all([itemOf(found.file, x.sellItem), itemOf(found.file, x.currencyItem)])
      if (sells && paid) orders.push({ item: sells.id, amount: x.sellItemAmount || 1, blueprint: !!x.sellItemAsBP, currency: paid.id, price: x.currencyAmount || 1, stock: x.maxStock > 0 ? x.maxStock : FULL, refill: x.refillAmount || 1, delay: x.refillDelay || 0 })
    }
    return orders.length ? { orders } : undefined
  }

  if (!('lootDefinition' in data)) return undefined
  const known = new Map<string, GameLoot['items'][number]>()
  let count = 0
  const add = (item: number, min: number, max: number, blueprint: boolean, times: number) => {
    const key = `${item}|${min}|${max}|${blueprint}`
    const same = known.get(key)
    if (same) same.weight += times
    else known.set(key, { item, min, max, blueprint, weight: times })
    count += times
  }
  /** `times` is how often it is drawn from this list, on average. */
  const draw = async (from: AssetFile, ref: any, times: number, depth = 0): Promise<void> => {
    const found = times > 0 && depth < MOST_DEPTH ? await db.resolve(from, ref) : null
    if (!found) return
    const list = await found.file.read(found.info)
    const parts: any[] = list.subSpawn ?? []
    if (parts.length) {
      const total = parts.reduce((sum, x) => sum + Math.max(0, x.weight), 0)
      for (const x of parts) if (total) await draw(found.file, x.category, (times * Math.max(0, x.weight) * (1 + (x.extraSpawns || 0))) / total, depth + 1)
      return
    }
    for (const x of list.items ?? []) {
      const item = await itemOf(found.file, x.itemDef)
      const min = Math.max(1, Math.round(x.amount || 1))
      if (item) add(item.id, min, Math.max(min, Math.round(x.maxAmount || 0)), item.isBlueprint, times)
    }
  }
  // Some are only for servers that play in another age.
  const slots = (data.LootSpawnSlots ?? []).filter((x: any) => !x.eras?.length || x.eras.includes(0))
  if (slots.length) for (const x of slots) await draw(file, x.definition, (x.numberToSpawn || 0) * (x.probability ?? 1))
  else await draw(file, data.lootDefinition, data.maxDefinitionsToSpawn || 1)
  if (data.scrapAmount > 0) add(SCRAP, data.scrapAmount, data.scrapAmount, false, 1)
  if (!count) return undefined
  const loot = [...known.values()].sort((a, b) => b.weight - a.weight).map((x) => ({ ...x, weight: Math.max(0.01, Math.round((x.weight / count) * 10000) / 100) }))
  return { loot: { min: Math.max(1, Math.floor(count)), max: Math.max(1, Math.ceil(count)), items: loot } }
}
