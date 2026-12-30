import { ref, shallowRef } from 'vue'

const ITEMS_URL = 'https://api.carbonmod.gg/meta/rust/items.json'

/** In the order the game counts them. The gaps are its search, favourites and the like. */
const CATEGORIES: Record<number, ItemCategory> = { 0: 'weapons', 1: 'building', 2: 'items', 3: 'resources', 4: 'clothing', 5: 'tools', 6: 'medical', 7: 'food', 8: 'ammo', 9: 'traps', 10: 'other', 13: 'components', 16: 'electrical', 17: 'fun' }
export type ItemCategory = 'weapons' | 'ammo' | 'medical' | 'food' | 'clothing' | 'tools' | 'resources' | 'components' | 'building' | 'electrical' | 'items' | 'traps' | 'fun' | 'other'

export interface ItemInfo {
  shortName: string
  name: string
  description: string
  category: ItemCategory
  /** How many fit in a slot, unless the server changed it. */
  stack: number
}

/** What can be given. */
export const itemList = shallowRef<ItemInfo[]>([])
/** Every item by short name, also hidden ones like photos. */
const allItems = shallowRef(new Map<string, ItemInfo>())
/** Whether the list couldn't be loaded. Typing a short name works without it. */
export const isListMissing = ref(false)
let request: Promise<void> | undefined

/** Every item in Rust, with names to read. Over a megabyte, so only when someone looks at one or starts to give one. */
export function loadItems() {
  request ??= fetch(ITEMS_URL)
    .then((response) => response.json() as Promise<{ ShortName: string; DisplayName: string; Description: string | null; Stack: number; Category: number; Hidden: boolean }[]>)
    .then((items) => {
      const infoOf = (x: (typeof items)[number]) => ({ shortName: x.ShortName, name: x.DisplayName, description: x.Description ?? '', category: CATEGORIES[x.Category] ?? 'other', stack: x.Stack })
      allItems.value = new Map(items.map((x) => [x.ShortName, infoOf(x)]))
      itemList.value = items
        .filter((x) => !x.Hidden)
        .map(infoOf)
        .sort((a, b) => a.name.localeCompare(b.name))
      isListMissing.value = false
    })
    .catch(() => {
      isListMissing.value = true
      request = undefined
    })
  return request
}

/** Undefined while the items aren't loaded. */
export const itemInfo = (shortName: string) => allItems.value.get(shortName)

export const nameOfItem = (shortName: string) => itemInfo(shortName)?.name ?? shortName

/** 0 while the items aren't loaded. */
export const stackOfItem = (shortName: string) => itemInfo(shortName)?.stack ?? 0
