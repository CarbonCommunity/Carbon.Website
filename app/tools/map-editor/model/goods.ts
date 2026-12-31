import type { LootProfile, ShopOrder } from './logic'

/** Rust's own vending machines have no more places than this. */
export const MOST_ORDERS = 7
export const SCRAP = -932201673
export const newOrder = (): ShopOrder => ({ item: 0, amount: 1, blueprint: false, currency: SCRAP, price: 10, stock: 10, refillMinutes: 10 })
export const newLoot = (): Omit<LootProfile, 'key' | 'kind' | 'name'> => ({ min: 1, max: 2, refreshMinutes: 15, stays: false, items: [{ item: SCRAP, min: 5, max: 10, weight: 10, blueprint: false }] })
