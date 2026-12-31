import type { PrefabFacts } from '../../rust-files/catalog'

/** What burns, shines or plays from the start when it is on, or doesn't. */
const HAS_SWITCH = /Oven|^Stove$|LightSource|Lantern|Candle|^ElectricSwitch$|^EngineSwitch$|Generator$|BoomBox|^FlagTogglePhotoFrame$|FogMachine|StrobeLight|^Recycler$/
/** The game's scripts for things with an inventory anyone can look into. */
const CONTAINERS = /^(LootContainer|LootContainerAchievement|FreeableLootContainer|HackableLockedCrate|LockedByEntCrate|SupplyDrop|WhitelistLootContainer|StorageContainer|BoxStorage|DisplayingBoxStorage|VisualStorageContainer|StashContainer|Locker)$/
/** NPCs that can have settings of their own. The older ones have an inventory, the newer ones only a weapon. */
const OLD_NPCS = /^(HumanNPC|ScientistNPC|BanditGuard|ScarecrowNPC|TunnelDweller|UnderwaterDweller|GingerbreadNPC)$/
const NEW_NPCS = /^ScientistNPC2$/
const ANIMALS = /^(Bear|PolarBear|Boar|Chicken|Crocodile|Panther|Stag|Tiger|Wolf2)$/
const SHOPS = /^(NPCVendingMachine|InvisibleVendingMachine)$/
/** What has no health, but can be taken or used up. */
const COMES_BACK = /Collectible|Resource|^Ore|Tree|Bush|JunkPile|Pickup|Growable|DiveSite|Vehicle|Car$|Boat|copter|Horse|Barrel/
/** The game gives this much health to what nobody should break. */
const ENDLESS = 900000

/** What goes through a socket, by the number the game has for it. The third kind goes with all. */
export const SOCKET_KINDS = ['electric', 'fluid', 'kinetic', 'any', 'industrial'] as const
const [ELECTRIC, ANY] = [0, 3]
export const areSame = (output: number, input: number) => output === input || output === ANY || input === ANY

export const hasSwitch = (facts: PrefabFacts | null | undefined) => !!facts?.scripts.some((x) => HAS_SWITCH.test(x))

/** What the server can do with something it spawns, by what the game's files say about it. */
export function abilitiesOf(facts: PrefabFacts | null | undefined) {
  const isA = (kind: RegExp) => !!facts?.scripts.some((x) => kind.test(x))
  const { health = 0, takesLock = false, opens = false, isPickedUp = false, inputs = [], outputs = [], pictures } = facts ?? {}
  const breaks = health > 0 && health < ENDLESS
  const isShop = isA(SHOPS)
  const holds = !isShop && isA(CONTAINERS)
  const isAnimal = isA(ANIMALS)
  const isNewNpc = isA(NEW_NPCS)
  const isNpc = isAnimal || isNewNpc || isA(OLD_NPCS)
  const wires = inputs.length > 0 || outputs.length > 0
  return {
    isShop, holds, isAnimal, isNewNpc, isNpc, breaks, opens, wires,
    returns: breaks || isPickedUp || holds || isNpc || isA(COMES_BACK),
    locked: isPickedUp || wires || !!pictures,
    powered: inputs.some((x) => areSame(ELECTRIC, x.type)),
    starts: opens || hasSwitch(facts),
    code: takesLock,
  }
}
