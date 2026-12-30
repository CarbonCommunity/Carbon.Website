import type { Inventory, Item, LootContainer, Slot } from '../../server/calls'

/** The items of a container, null for those that only the server can tell about. */
function itemsOf(list: Inventory, { container }: Slot) {
  if (container === 'main' || container === 'belt' || container === 'wear') return list[container]
  if (container === 'backpack') return list.backpack?.items ?? null
  if (container.startsWith('loot')) return list.looting?.containers[Number(container.slice(4))]?.items ?? null
  return null
}

function withItems(list: Inventory, { container }: Slot, items: Item[]): Inventory {
  if (container === 'main' || container === 'belt' || container === 'wear') return { ...list, [container]: items }
  if (container === 'backpack') return { ...list, backpack: { ...list.backpack!, items } }
  const index = Number(container.slice(4))
  const containers = list.looting!.containers.map((x, i): LootContainer => (i === index ? { ...x, items } : x))
  return { ...list, looting: { ...list.looting!, containers } }
}

/** With another item in a slot, or none. */
function placed(list: Inventory, slot: Slot, item: Item | undefined) {
  const rest = itemsOf(list, slot)!.filter((x) => x.position !== slot.position)
  return withItems(list, slot, item ? [...rest, { ...item, position: slot.position }] : rest)
}

/** The place among the clothes where a backpack goes. */
export const BACKPACK_SLOT = 7

/**
 * What it looks like after `amount` of an item went to a slot, as far as the page can know. The server's answer comes
 * right after and wins. `stack` is how many fit on one, 0 when that isn't known.
 */
export function moved(list: Inventory, from: Slot, to: Slot, amount: number, stack: number): Inventory {
  const next = afterMove(list, from, to, amount, stack)
  const isBackpack = [from, to].some((x) => x.container === 'wear' && x.position === BACKPACK_SLOT)
  // What is in the next one isn't known yet.
  return isBackpack && next !== list && next.backpack ? { ...next, backpack: null } : next
}

function afterMove(list: Inventory, from: Slot, to: Slot, amount: number, stack: number): Inventory {
  const item = itemsOf(list, from)?.find((x) => x.position === from.position)
  if (!item) return list
  const rest = amount < item.amount ? { ...item, amount: item.amount - amount } : undefined
  if (to.container === 'drop' || to.container === 'delete') return placed(list, from, rest)
  const others = itemsOf(list, to)
  // Only the server knows where it fits.
  if (!others || to.position < 0) return list
  const other = others.find((x) => x.position === to.position)
  if (!other) return placed(placed(list, from, rest), to, { ...item, amount })
  if (other.id === item.id && stack !== 1) {
    const added = stack ? Math.min(amount, stack - other.amount) : amount
    if (added <= 0) return list
    return placed(placed(list, from, added < item.amount ? { ...item, amount: item.amount - added } : undefined), to, { ...other, amount: other.amount + added })
  }
  // A part of a stack can't change places with something else.
  return rest ? list : placed(placed(list, from, other), to, item)
}
