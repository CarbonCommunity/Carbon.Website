import type { LogType } from '../calls'

export interface DemoPlugin {
  name: string
  file: string
  version: string
  author: string
  description: string
  permissions: string[]
  hooks: string[]
}

export const DEMO_PLUGINS: DemoPlugin[] = [
  { name: 'Homes', file: 'Homes.cs', version: '2.3.1', author: 'Maren', description: 'Players can set a home and come back to it.', permissions: ['homes.use', 'homes.vip', 'homes.admin'], hooks: ['OnServerInitialized', 'OnPlayerConnected', 'CanBuild', 'OnEntityKill'] },
  { name: 'Starter Kit', file: 'StarterKit.cs', version: '1.4.0', author: 'Pike', description: 'Gives new players a set of tools.', permissions: ['starterkit.use', 'starterkit.edit'], hooks: ['OnPlayerRespawned', 'OnPlayerConnected'] },
  { name: 'Night Skip', file: 'NightSkip.cs', version: '1.0.6', author: 'Maren', description: 'Players vote to skip the night.', permissions: ['nightskip.vote'], hooks: ['OnTick', 'OnPlayerChat'] },
  { name: 'Loot Tables', file: 'LootTables.cs', version: '4.1.2', author: 'Osric', description: 'Changes what crates and barrels hold.', permissions: ['loottables.edit'], hooks: ['OnLootSpawn', 'OnEntitySpawned', 'OnServerInitialized'] },
  { name: 'Raid Alarm', file: 'RaidAlarm.cs', version: '0.9.3', author: 'Tove', description: 'Tells the owner when their base is attacked.', permissions: ['raidalarm.use'], hooks: ['OnEntityTakeDamage', 'OnEntityDeath'] },
  { name: 'Welcome', file: 'Welcome.cs', version: '1.0.0', author: 'You', description: 'Greets everyone who joins.', permissions: [], hooks: ['OnPlayerConnected'] },
  { name: 'Teleporter', file: 'Teleporter.cs', version: '0.2.0', author: 'You', description: 'Takes admins where they look.', permissions: [], hooks: [] },
]

export const DEMO_MODULES = [{ name: 'VanishModule', permissions: ['vanish.allow', 'vanish.unlock'] }]

export const NAMES = ['Birchwood', 'mossy_oak', 'Rook', 'Tin Can Tom', 'Lumen', 'Quarryhand', 'nettle', 'Old Salt', 'Junebug', 'Halfpipe', 'Kestrel', 'BarrelBandit', 'Ferrous', 'pine.tar', 'Dustin', 'Wren', 'Copperhead', 'Sable', 'Tumbleweed', 'Gravel', 'marsh', 'Ozark', 'Flint & Steel', 'Pebble']

export const CHATTER = [
  'anyone selling low grade?',
  'who took my horse',
  'outpost has cheap metal right now',
  'gg on the heli',
  'is the wipe on thursday?',
  'need one more for the dome',
  'can an admin check the airfield, a card is stuck',
  'thanks for the scrap',
  'night vote please',
  'bandit camp shop at F8 restocked',
  'whoever lives at the lighthouse, your door is open',
  'lag is gone, nice',
]

export const LOGS: [type: LogType, text: string][] = [
  ['Log', 'Saved 21,408 ents, cache(0.01), write(0.05), disk(0.02).'],
  ['Log', 'Saving complete'],
  ['Log', '[event] assets/prefabs/npc/cargo plane/cargo_plane.prefab'],
  ['Log', '[Loot Tables] Refilled 312 crates'],
  ['Log', '[Homes] Saved 148 homes'],
  ['Log', '[event] assets/prefabs/npc/patrol helicopter/patrolhelicopter.prefab'],
  ['Warning', '[Raid Alarm] No answer from the web request after 30s'],
  ['Warning', 'Calling \'OnTick\' on \'Night Skip v1.0.6\' took longer than 100ms'],
  ['Error', 'Failed to call hook \'OnEntityTakeDamage\' on plugin \'Raid Alarm v0.9.3\' (NullReferenceException: Object reference not set to an instance of an object)'],
]

/** Item, ID, amount, how worn it is. */
export type DemoItem = [shortName: string, id: number, amount: number, condition?: number]

/** `backpack` is what is in the large backpack they wear. */
export const LOADOUTS: { main: DemoItem[]; belt: DemoItem[]; wear: DemoItem[]; backpack?: DemoItem[] }[] = [
  {
    main: [['wood', -151838493, 1000], ['wood', -151838493, 640], ['stones', -2099697608, 870], ['metal.fragments', 69511070, 340], ['lowgradefuel', -946369541, 188], ['scrap', -932201673, 412], ['ammo.rifle', -1211166256, 128], ['ammo.rifle', -1211166256, 54], ['cloth', -858312878, 260], ['photo', 62577426, 1], ['note', 1414245162, 1]],
    belt: [['rifle.ak', 1545779598, 1, 0.74], ['syringe.medical', 1079279582, 2], ['building.planner', 1525520776, 1], ['hammer', 200773292, 1, 0.9]],
    wear: [['metal.facemask', -194953424, 1, 0.66], ['metal.plate.torso', 1110385766, 1, 0.81], ['hoodie', 1751045826, 1, 0.95], ['pants', 237239288, 1, 0.92], ['shoes.boots', -1549739227, 1, 0.88]],
    backpack: [['metal.refined', 317398316, 85], ['ammo.pistol', 785728077, 96], ['corn', 1367190888, 12], ['sunglasses', 352321488, 1, 0.6]],
  },
  {
    main: [['wood', -151838493, 830], ['stones', -2099697608, 440], ['mushroom', -1962971928, 9], ['cloth', -858312878, 74]],
    belt: [['rock', 963906841, 1, 0.8], ['bow.hunting', 1443579727, 1, 0.55], ['arrow.wooden', -1234735557, 24], ['bandage', -2072273936, 3]],
    wear: [['burlap.shirt', 602741290, 1, 0.7], ['burlap.trousers', 1992974553, 1, 0.64]],
  },
  {
    main: [['sulfur.ore', -1157596551, 780], ['metal.ore', -4031221, 1000], ['metal.ore', -4031221, 215], ['fat.animal', -1018587433, 64], ['leather', 1381010055, 38], ['can.beans', -700591459, 4]],
    belt: [['pistol.semiauto', 818877484, 1, 0.61], ['pickaxe', -1302129395, 1, 0.43], ['hatchet', -1252059217, 1, 0.71], ['largemedkit', 254522515, 1]],
    wear: [['coffeecan.helmet', -803263829, 1, 0.52], ['roadsign.jacket', -2002277461, 1, 0.77], ['roadsign.kilt', 1850456855, 1, 0.69], ['jacket', -1163532624, 1, 0.9], ['pants', 237239288, 1, 0.8]],
  },
]

/** What is in the boxes at home. */
export const BOX: DemoItem[] = [['wood', -151838493, 1000], ['wood', -151838493, 1000], ['wood', -151838493, 710], ['stones', -2099697608, 1000], ['stones', -2099697608, 325], ['metal.fragments', 69511070, 1000], ['metal.refined', 317398316, 100], ['metal.refined', 317398316, 12], ['sulfur', -1581843485, 1000], ['gunpowder', -265876753, 460], ['charcoal', -1938052175, 1000], ['gears', 479143914, 14], ['metalpipe', 95950017, 20], ['metalspring', -1021495308, 9], ['roadsigns', 1199391518, 7], ['rope', 1414245522, 31], ['sewingkit', 1234880403, 12], ['techparts', 73681876, 6], ['smg.mp5', 1318558775, 1, 0.38], ['shotgun.pump', 795371088, 1, 0.9], ['grenade.f1', 143803535, 3], ['weapon.mod.silencer', -1850571427, 1, 0.55], ['weapon.mod.lasersight', -132516482, 1, 1], ['diesel_barrel', 1568388703, 3]]

/** How many fit in a slot, for those of which it's more than one. */
export const STACKS: Record<string, number> = { 'ammo.pistol': 128, 'ammo.rifle': 128, 'arrow.wooden': 64, bandage: 3, 'can.beans': 10, corn: 20, diesel_barrel: 20, gears: 20, 'grenade.f1': 3, lowgradefuel: 500, metalpipe: 20, metalspring: 20, 'metal.refined': 100, mushroom: 10, roadsigns: 20, rope: 50, sewingkit: 20, 'syringe.medical': 2, techparts: 50, photo: 1, note: 1, 'building.planner': 1, largemedkit: 1, largebackpack: 1 }
