import { computed, ref, shallowRef } from 'vue'
import { inventory, moveItem, moveSlot, unloadItem, type Container, type Inventory, type Item, type ItemContainer, type Slot } from '../../server/calls'
import { ask } from '../ask'
import { number, quote } from '../format'
import { itemInfo, itemList, loadItems, nameOfItem, stackOfItem } from '../items'
import { usePanel, usePoll } from '../panel'
import { change, messageOf, toast } from '../toasts'
import { BACKPACK_SLOT, moved } from './moved'

export { BACKPACK_SLOT }

/** Of everything they carry, when the name isn't a known one: the server also takes a part of a name. */
const totalOf = (list: Inventory, shortName?: string) => [...list.main, ...list.belt, ...list.wear, ...(list.backpack?.items ?? [])].filter((x) => !shortName || x.shortName === shortName).reduce((sum, x) => sum + x.amount, 0)

export const describeItem = (item: Item) => `${nameOfItem(item.shortName)}${item.amount > 1 ? `, ${number(item.amount)}` : ''}${item.hasCondition ? `, ${Math.round(item.conditionLeft * 100)}% left` : ''}`

/** Servers with an older Carbon don't send which item it is, only what kind. */
const isSame = (a: Item | undefined, b: Item) => !!a && (b.uid ? a.uid === b.uid : a.id === b.id) && a.amount === b.amount

const isSlot = (a: Slot | null, b: Slot) => a?.container === b.container && a.position === b.position

/** Looks again quickly while there is something to see. Who sleeps only changes when someone robs them. */
const [AWAKE, ASLEEP] = [1000, 2500]

/** What a player carries and has open, kept up to date. Selecting an item only shows it. Items move by dragging, with the right mouse button, or with the Move button for keyboards and phones. */
export function useInventory(steamId: string, isOnline: () => boolean) {
  const { session, can } = usePanel()
  const isAllowed = can('players_inventory')
  const data = shallowRef<Inventory | null>(null)
  const problem = ref('')
  const picked = ref<Slot | null>(null)
  /** What the pointer carries, and how many of it. What is selected stays selected. */
  const lifted = shallowRef<{ slot: Slot; item: Item; amount: number } | null>(null)
  /** Where it would go right now. */
  const over = shallowRef<Slot | null>(null)
  /** How many of the picked item go to the slot that is pressed next, 0 while none is waited for. */
  const placing = ref(0)

  /** How often something was moved here. */
  let changes = 0

  /** Says whether the answer was used. One that was asked for before the latest move is out of date. */
  async function refresh() {
    const asked = changes
    try {
      const answer = await inventory(session.link, steamId)
      if (asked !== changes) return false
      data.value = answer
      problem.value = ''
      return true
    } catch (error) {
      if (!data.value) problem.value = messageOf(error)
      throw error
    }
  }
  usePoll(
    () => (isAllowed ? refresh() : undefined),
    () => (isOnline() ? AWAKE : ASLEEP)
  )

  /** Older servers can only move what the player carries, and only whole stacks. */
  const isFull = computed(() => !!data.value?.ids)

  function containerOf(name: Container, from = data.value): ItemContainer | undefined {
    if (!from) return
    if (name === 'main' || name === 'belt' || name === 'wear') return { capacity: { main: 24, belt: 6, wear: 8 }[name], items: from[name] }
    if (name === 'backpack') return from.backpack ?? undefined
    if (name.startsWith('loot')) return from.looting?.containers[Number(name.slice(4))]
    const { inside, contents } = findItem(name.slice(3))?.details ?? {}
    return inside && { capacity: inside.capacity, items: contents! }
  }

  const everything = computed(() => (data.value ? [...data.value.main, ...data.value.belt, ...data.value.wear, ...(data.value.backpack?.items ?? []), ...(data.value.looting?.containers.flatMap((x) => x.items) ?? [])] : []))
  const findItem = (uid: string) => everything.value.find((x) => x.uid === uid)
  /** What the server calls it. */
  const idOf = (name: Container) => (name.startsWith('in:') ? findItem(name.slice(3))?.details?.inside?.id : data.value?.ids?.[name])

  const itemAt = ({ container, position }: Slot) => containerOf(container)?.items.find((x) => x.position === position)
  const isPicked = (slot: Slot) => isSlot(picked.value, slot)
  const isLifted = (slot: Slot) => isSlot(lifted.value?.slot ?? null, slot)
  const isOver = (slot: Slot) => isSlot(over.value, slot)
  const pickedItem = computed(() => (picked.value ? itemAt(picked.value) : undefined))
  /** Whether things can go in and out of it here. */
  const canMove = (name: Container) => isFull.value || !/^(loot|in:)/.test(name)

  function pick(slot: Slot | null) {
    picked.value = slot
    placing.value = 0
    if (slot) void loadItems()
  }

  /** Nothing the server says about it. It only says no. */
  const stayed = (name: string) => toast('bad', `${name} stayed where it was. It may not fit there.`)

  /** `amount` is 0 for all of it. */
  async function move(from: Slot, to: Slot, amount = 0) {
    const item = itemAt(from)
    if (!item || isSlot(from, to) || !canMove(from.container)) return
    // A backpack can't go into itself.
    if (to.container === 'backpack' && from.container === 'wear' && from.position === BACKPACK_SLOT) return
    const part = amount < item.amount ? amount : 0
    if (to.container === 'delete' && !(await isSure(item, part || item.amount))) return
    if (item.uid && isFull.value) await moveById(item, from, to, part)
    else await moveBySlot(item, from, to)
  }

  function isSure(item: Item, amount: number) {
    const question = { title: `Delete ${nameOfItem(item.shortName)}?`, text: `${amount > 1 ? `All ${number(amount)} are` : 'It’s'} gone for good. Drop it instead to leave it on the ground.`, confirm: 'Delete', isDangerous: true }
    return ask(question).then((x) => x !== null)
  }

  async function moveById(item: Item, from: Slot, to: Slot, part: number) {
    const name = nameOfItem(item.shortName)
    const container = idOf(to.container)
    const before = data.value!
    // It shows right away. What the server sends next has the last word.
    data.value = moved(before, from, to, part || item.amount, stackOfItem(item.shortName))
    changes++
    try {
      const hasMoved = await moveItem(session.link, steamId, item.uid!, to, container ?? '0', part)
      await refresh().catch(() => {})
      if (!hasMoved) stayed(name)
    } catch (error) {
      changes++
      data.value = before
      toast('bad', `${name} wasn’t moved. ${messageOf(error)}`)
    }
  }

  async function moveBySlot(wanted: Item, from: Slot, to: Slot) {
    const name = nameOfItem(wanted.shortName)
    if (to.container === 'delete') {
      // The server only knows the slot, and the player may have put something else there by now.
      await refresh().catch(() => {})
      if (!isSame(itemAt(from), wanted)) {
        toast('bad', `${name} isn’t in that slot anymore. Nothing was deleted.`)
        return
      }
    }
    const item = itemAt(from)!
    const before = data.value!
    try {
      moveSlot(session.link, steamId, from, to)
      // The server does things in order, so what it sends next already has the move in it.
      data.value = moved(before, from, to, item.amount, stackOfItem(item.shortName))
      changes++
      if ((await refresh()) && isSame(itemAt(from), item)) stayed(name)
    } catch (error) {
      if (data.value === before) toast('bad', `${name} wasn’t moved. ${messageOf(error)}`)
    }
  }

  /** What the right mouse button does in the game: over to what they have open, or back. Without anything open, onto their body, their belt or into their pockets. */
  async function send(slot: Slot) {
    const item = itemAt(slot)
    if (!item) return
    await loadItems()
    const isCarried = !/^(loot|in:)/.test(slot.container)
    const canStore = isCarried && !!data.value?.looting && canMove('loot0')
    const isClothing = itemInfo(item.shortName)?.category === 'clothing'
    const container = canStore ? 'loot0' : slot.container !== 'main' ? 'main' : isClothing ? 'wear' : 'belt'
    if (isPicked(slot)) pick(null)
    await move(slot, { container, position: -1 })
  }

  /** Puts what is picked there. */
  function put(to: Slot) {
    const [from, amount] = [picked.value, placing.value]
    pick(null)
    if (from) void move(from, to, amount)
  }

  function lift(slot: Slot, amount: number) {
    const item = itemAt(slot)
    if (!item || !canMove(slot.container)) return false
    lifted.value = { slot, item, amount: isFull.value ? Math.min(item.amount, Math.max(1, amount)) : item.amount }
    void loadItems()
    return true
  }

  /** Lets go of what the pointer carries, over a slot or over nothing. */
  function drop() {
    const [from, to] = [lifted.value, over.value]
    lifted.value = over.value = null
    if (!from || !to) return
    // The details stay with the item they are about.
    const isWhole = from.amount >= from.item.amount
    if (isPicked(from.slot) && isWhole) pick(to.container === 'drop' || to.container === 'delete' ? null : to)
    void move(from.slot, to, from.amount)
  }

  function letGo() {
    lifted.value = over.value = null
  }

  function press(slot: Slot) {
    if (placing.value && !isPicked(slot)) put(slot)
    else pick(isPicked(slot) || !itemAt(slot) ? null : slot)
  }

  async function unload(slot: Slot) {
    const item = itemAt(slot)
    if (!item?.uid) return
    const name = nameOfItem(item.shortName)
    try {
      const isUnloaded = await unloadItem(session.link, steamId, item.uid)
      await refresh().catch(() => {})
      if (!isUnloaded) toast('bad', `${name} wasn’t unloaded. The server doesn’t allow it right now.`)
    } catch (error) {
      toast('bad', `${name} wasn’t unloaded. ${messageOf(error)}`)
    }
  }

  /** `text` is a name or a short name. Says whether it arrived. */
  async function give(text: string, amount: number) {
    const wanted = text.trim().toLowerCase()
    const shortName = itemList.value.find((x) => x.name.toLowerCase() === wanted)?.shortName ?? wanted
    if (!shortName || !data.value) return false
    const known = itemInfo(shortName)?.shortName
    const before = totalOf(data.value, known)
    return change({
      write: () => session.run(`inventory.giveto ${steamId} ${quote(shortName)} ${amount}`),
      check: async () => {
        await refresh()
        return totalOf(data.value!, known) > before
      },
      done: `Gave ${number(amount)} ${nameOfItem(shortName)}`,
      failed: 'Nothing arrived. The name may be wrong or the inventory full.',
    })
  }

  return { data, problem, isAllowed, isFull, picked, pickedItem, placing, containerOf, itemAt, isPicked, isLifted, isOver, canMove, pick, press, put, send, lifted, over, lift, drop, letGo, unload, give }
}

export type InventoryState = ReturnType<typeof useInventory>
