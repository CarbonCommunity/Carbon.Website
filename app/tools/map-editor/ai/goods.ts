import { itemById, itemByName, itemsState, loadItems, visibleItems } from '../../layout-designer/state/items'
import { AI_STEPS } from '../model/ai-steps'
import { abilitiesOf } from '../model/entity-kinds'
import { MOST_ORDERS, newLoot, newOrder } from '../model/goods'
import type { LootEntry, LootProfile, ObjectOptions, Shop, ShopOrder } from '../model/logic'
import type { MapObject } from '../model/objects'
import { type Answer, counted, type Desk, filesOf, Refusal } from './desk'
import { byKeys, nameOf } from './things'

/** How long Rust's list of items may take to load (ms). */
const LOADING_MOST = 15_000
/** Of what is in a crate by itself, so many are named. */
const NAMED = 25

export async function readyItems() {
  void loadItems()
  const end = performance.now() + LOADING_MOST
  while (itemsState.value === 'loading' && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 100))
  if (itemsState.value !== 'ready') throw new Refusal('The list of Rust’s items didn’t load. Try again in a moment.')
}

function itemsLike(query: string) {
  const words = query.toLowerCase().split(/[\s._-]+/).filter(Boolean)
  return visibleItems.value.filter((x) => {
    const text = `${x.ShortName} ${x.DisplayName}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export async function findItems(_: Desk, { query, limit = 30 }: { query: string; limit?: number }): Promise<Answer> {
  await readyItems()
  const found = itemsLike(query)
  if (!found.length) return { text: 'No item has all of these words. Try fewer or other words.' }
  return { text: `${counted(found.length, 'item')}${found.length > limit ? `, the first ${limit}` : ''}:\n${found.slice(0, limit).map((x) => `${x.ShortName} | ${x.DisplayName}`).join('\n')}` }
}

export function itemOf(name: string) {
  const item = itemByName(name.trim().toLowerCase())
  if (item) return item
  const like = itemsLike(name).slice(0, 5)
  throw new Refusal(`There is no item “${name}”.${like.length ? ` Did you mean ${like.map((x) => x.ShortName).join(', ')}?` : ' Search with find_items.'}`)
}
const idOf = (name: string) => itemOf(name).Id
const itemName = (id: number) => itemById(id)?.ShortName ?? `item ${id}`

const amountText = (least: number, most: number) => (most > least ? `${least} to ${most} ` : least > 1 ? `${least} ` : '')
const lootText = ({ item, min, max, weight, blueprint }: LootEntry, total: number) => `${amountText(min, max)}${itemName(item)}${blueprint ? ' blueprint' : ''} (${Math.round((weight / total) * 1000) / 10}%)`
export const lootLine = ({ min, max, items }: Pick<LootProfile, 'min' | 'max' | 'items'>) => {
  const total = items.reduce((sum, x) => sum + x.weight, 0) || 1
  const sorted = [...items].sort((a, b) => b.weight - a.weight)
  return `${min === max ? counted(min, 'different item') : `${min} to ${max} different items`} of ${sorted.slice(0, NAMED).map((x) => lootText(x, total)).join(', ')}${items.length > NAMED ? ` and ${items.length - NAMED} rarer ones` : ''}`
}
export const orderText = ({ item, amount, blueprint, price, currency, stock, refillMinutes }: ShopOrder) => `${amount} ${itemName(item)}${blueprint ? ' blueprint' : ''} for ${price} ${itemName(currency)} (${stock} in stock, full again after ${refillMinutes} min)`

/** What the game itself puts in a crate or sells at a machine. */
export async function stockText({ editor }: Desk, path: string) {
  await readyItems()
  const stock = await editor.stockOf(path)
  if (stock?.loot?.items.length) return lootLine(stock.loot)
  if (stock?.orders?.length) return stock.orders.map((x) => `${x.amount} ${itemName(x.item)} for ${x.price} ${itemName(x.currency)}`).join(', ')
  return 'nothing'
}

/** The objects something is meant for, with what else is set for them. */
async function wearersOf(desk: Desk, keys: number[], kind: 'loot' | 'shop') {
  const { document, editor } = desk
  if (!keys.length) return { put: [] as ((name: string) => ObjectOptions)[], note: '' }
  filesOf(desk)
  const { found, note } = byKeys(desk, keys)
  const misfits: MapObject[] = []
  const put: ((name: string) => ObjectOptions)[] = []
  for (const object of found) {
    const path = editor.prefabs.pathOf(object.prefab)
    const can = abilitiesOf(path ? await editor.factsOf(path) : null)
    if (kind === 'loot' ? can.holds : can.isShop) put.push((name) => ({ ...(editor.optionsOf(object.key) ?? { key: document.nextKey(), kind: 'options', object: object.key }), [kind]: name }))
    else misfits.push(object)
  }
  const doubt = misfits.length ? `\n${misfits.slice(0, 10).map((x) => `key ${x.key} (${nameOf(desk, x)})`).join(', ')} can’t ${kind === 'loot' ? 'hold loot' : 'be a shop. Only vending machines of NPCs can, such as npcvendingmachine.prefab'}.` : ''
  if (!put.length) throw new Refusal(`Nothing was changed.${doubt}`)
  return { put, note: `${doubt}${note}` }
}

interface LootInput {
  name: string
  items?: { item: string; min?: number; max?: number; weight?: number; is_blueprint?: boolean }[]
  min_items?: number
  max_items?: number
  refresh_minutes?: number
  stays?: boolean
  objects?: number[]
}

const usersOf = ({ document }: Desk, kind: 'loot' | 'shop', name: string) => [...document.logic.values()].filter((x) => x.kind === 'options' && x[kind] === name).length

export async function setLoot(desk: Desk, input: LootInput): Promise<Answer> {
  const { document, step } = desk
  await readyItems()
  const name = input.name.trim()
  if (!name) throw new Refusal('The list needs a name.')
  const old = [...document.logic.values()].find((x): x is LootProfile => x.kind === 'loot' && x.name === name)
  if (!old && !input.items) throw new Refusal(`There is no loot list “${name}” yet. Say which items are in it.`)
  const items = input.items?.map(({ item, min = 1, max = min, weight = 10, is_blueprint: blueprint = false }): LootEntry => ({ item: idOf(item), min, max: Math.max(min, max), weight, blueprint }))
  const from = old ?? { ...newLoot(), min: 1, max: Math.min(2, items!.length) }
  const min = input.min_items ?? Math.min(from.min, input.max_items ?? Infinity)
  const loot: LootProfile = { ...from, key: old?.key ?? document.nextKey(), kind: 'loot', name, min, max: Math.max(min, input.max_items ?? from.max), refreshMinutes: input.refresh_minutes ?? from.refreshMinutes, stays: input.stays ?? from.stays, items: items ?? from.items }
  const { put, note } = await wearersOf(desk, input.objects ?? [], 'loot')
  await step(AI_STEPS.loot, function* () {
    document.change('logic', [loot, ...put.map((x) => x(name))])
  })
  const count = usersOf(desk, 'loot', name)
  return { text: `${old ? 'Changed' : 'Made'} the loot list “${name}” (key ${loot.key}): ${lootLine(loot)}. New loot after ${loot.refreshMinutes} min${loot.stays ? ', and it stays when it’s empty' : ''}. ${count ? `${counted(count, 'object has', 'objects have')} it.` : 'No object has it yet: name some in "objects".'}${note}` }
}

interface ShopInput {
  name: string
  orders?: { item: string; amount?: number; is_blueprint?: boolean; price: number; currency?: string; stock?: number; refill_minutes?: number }[]
  has_fixed_prices?: boolean
  objects?: number[]
}

export async function setShop(desk: Desk, input: ShopInput): Promise<Answer> {
  const { document, step } = desk
  await readyItems()
  const name = input.name.trim()
  if (!name) throw new Refusal('The shop needs a name.')
  const old = [...document.logic.values()].find((x): x is Shop => x.kind === 'shop' && x.name === name)
  if (!old && !input.orders) throw new Refusal(`There is no shop “${name}” yet. Say what it sells.`)
  if ((input.orders?.length ?? 0) > MOST_ORDERS) throw new Refusal(`A machine sells ${MOST_ORDERS} different things at most.`)
  const orders = input.orders?.map(({ item, amount, is_blueprint: blueprint = false, price, currency, stock, refill_minutes: refillMinutes }): ShopOrder => {
    const usual = newOrder()
    return { item: idOf(item), blueprint, price, amount: amount ?? usual.amount, currency: currency === undefined ? usual.currency : idOf(currency), stock: stock ?? usual.stock, refillMinutes: refillMinutes ?? usual.refillMinutes }
  })
  const shop: Shop = { key: old?.key ?? document.nextKey(), kind: 'shop', name, fixedPrices: input.has_fixed_prices ?? old?.fixedPrices ?? true, orders: orders ?? old!.orders }
  const { put, note } = await wearersOf(desk, input.objects ?? [], 'shop')
  await step(AI_STEPS.shop, function* () {
    document.change('logic', [shop, ...put.map((x) => x(name))])
  })
  const count = usersOf(desk, 'shop', name)
  return { text: `${old ? 'Changed' : 'Made'} the shop “${name}” (key ${shop.key}):\n${shop.orders.map(orderText).join('\n')}\n${count ? `${counted(count, 'machine sells', 'machines sell')} this.` : 'No machine sells this yet: name some in "objects".'}${note}` }
}
