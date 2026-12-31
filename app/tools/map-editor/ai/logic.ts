import type { Vec3 } from '../format/world-file'
import { AI_STEPS } from '../model/ai-steps'
import { type BradleyPath, type CargoPath, type LogicItem, type MapRules, RULES } from '../model/logic'
import { evenly, flatDistance, isLoop, lengthOf, routeKind, smoothLine } from '../model/routes'
import type { MapZone } from '../model/zones'
import { npcId } from './definitions'
import { type Answer, counted, type Desk, onMap, type Place, Refusal, round } from './desk'
import { isEmpty } from './devices'
import { lootLine, orderText, readyItems } from './goods'
import { nameOf } from './things'

/** Metres between the points of a ship route and of a patrol, as when a person draws them. */
const SHIP_GAP = 60
const PATROL_GAP = 12
/** The ship runs aground in less water than this (m), and it is this long, so land beside it matters too. */
const SHIP_DEPTH = 12
const SHIP_SIDE = 60
/** Bradley doesn't drive up more than this well (a part of the way). */
const PATROL_STEEP = 0.45
const NAMED = 40

const itemsOf = ({ document }: Desk) => [...document.logic.values()]
const spot = ([x, , z]: Vec3) => `${round(x)}, ${round(z)}`

/** Where something goes on for a while is told as one stretch. The ends of a loop belong together. */
function stretches(nodes: Vec3[], isBad: (node: Vec3) => boolean) {
  const runs: Vec3[][] = []
  nodes.forEach((x, i) => {
    if (!isBad(x)) return
    if (i && isBad(nodes[i - 1])) runs.at(-1)!.push(x)
    else runs.push([x])
  })
  if (runs.length > 1 && isBad(nodes[0]) && isBad(nodes.at(-1)!)) runs[0].unshift(...runs.pop()!)
  return runs.map((run) => (run.length === nodes.length ? 'all the way' : run.length > 1 ? `from ${spot(run[0])} to ${spot(run.at(-1)!)}` : `at ${spot(run[0])}`))
}

export async function drawShipRoute(desk: Desk, { points }: { points: Place[] }): Promise<Answer> {
  const { document, step } = desk
  // It goes around the map, so it may be further out than the land.
  const nodes = smoothLine(points.map(([x, z]) => [x, 0, z] as Vec3), true, SHIP_GAP)
  if (flatDistance(nodes[0], nodes.at(-1)!) < 1) nodes.pop()
  const old = itemsOf(desk).filter((x) => x.kind === 'cargo').map((x) => x.key)
  const route: CargoPath = { key: document.nextKey(), kind: 'cargo', nodes }
  await step(AI_STEPS.ship, function* () {
    document.change('logic', [route], old)
  })
  const half = document.size / 2
  const isShallow = (x: number, z: number) => Math.abs(x) < half && Math.abs(z) < half && document.heightAt(x, z) > -SHIP_DEPTH
  const aground = stretches(nodes, ([x, , z]) => [[0, 0], [SHIP_SIDE, 0], [-SHIP_SIDE, 0], [0, SHIP_SIDE], [0, -SHIP_SIDE]].some(([dx, dz]) => isShallow(x + dx, z + dz)))
  return { text: `${old.length ? 'Replaced the' : 'Drew a'} ship route (key ${route.key}), ${Math.round(lengthOf([...nodes, nodes[0]]))} m around.${aground.length ? ` It comes too close to land or runs through shallow water ${aground.slice(0, 12).join('; ')}${aground.length > 12 ? ` and in ${aground.length - 12} more places` : ''}. The ship is 150 m long and needs ${SHIP_DEPTH} m of water.` : ''}` }
}

interface PatrolInput {
  name?: string
  points?: Place[]
  along?: number
  is_loop?: boolean
  respawn_minutes?: number
}

export async function drawPatrol(desk: Desk, { name, points, along, is_loop: wantsLoop, respawn_minutes: respawnMinutes }: PatrolInput): Promise<Answer> {
  const { document, step } = desk
  const patrols = itemsOf(desk).filter((x): x is BradleyPath => x.kind === 'bradley')
  const old = patrols.find((x) => x.name === name)
  let line: Vec3[]
  let isRound = wantsLoop ?? true
  if (along !== undefined) {
    const road = document.paths.get(along)
    if (!road || !['ring', 'road', 'trail'].includes(routeKind(road))) throw new Refusal(`There is no road with the key ${along}. list_paths gives the keys.`)
    line = evenly(road.nodes, PATROL_GAP)
    // Not from one end of a road straight back to the other.
    isRound = isLoop(road.nodes)
  } else if (points && points.length > 1) {
    const stops = points.map((x) => onMap(document, x)).map(([x, z]) => [x, 0, z] as Vec3)
    line = stops.length > 2 ? smoothLine(stops, isRound, PATROL_GAP) : evenly(stops, PATROL_GAP)
  } else if (old) line = old.nodes
  else throw new Refusal('Say where it drives: two points or more, or with "along" the key of a road.')
  const nodes = line.map(([x, , z]) => [x, document.heightAt(x, z), z] as Vec3)
  if (isRound && nodes.length > 3 && flatDistance(nodes[0], nodes.at(-1)!) < 1) nodes.pop()
  let number = patrols.length + 1
  while (patrols.some((x) => x.name === `Bradley ${number}`)) number++
  const patrol: BradleyPath = { key: old?.key ?? document.nextKey(), kind: 'bradley', name: name?.trim() || `Bradley ${number}`, nodes, isLoop: isRound, respawnMinutes: respawnMinutes ?? old?.respawnMinutes ?? 0 }
  await step(old ? AI_STEPS.patrolChange : AI_STEPS.patrol, function* () {
    document.change('logic', [patrol])
  })
  const wet = nodes.filter((x) => x[1] < 0)
  const steep = nodes.filter((x, i) => i && Math.abs(x[1] - nodes[i - 1][1]) / Math.max(1, flatDistance(x, nodes[i - 1])) > PATROL_STEEP)
  const doubts = [...(wet.length ? [`It goes through water at ${wet.slice(0, 8).map(spot).join('; ')}.`] : []), ...(steep.length ? [`It is too steep at ${steep.slice(0, 8).map(spot).join('; ')}.`] : [])]
  return { text: `${old ? 'Changed' : 'Made'} the patrol “${patrol.name}” (key ${patrol.key}), ${Math.round(lengthOf(nodes))} m long, ${isRound ? 'as a loop' : 'back and forth'}. ${patrol.respawnMinutes ? `A new one comes ${patrol.respawnMinutes} min after it was destroyed.` : 'When a new one comes is the server’s own setting.'} It drives straight from point to point, through whatever stands there.${doubts.length ? ` ${doubts.join(' ')}` : ''}` }
}

interface RulesInput {
  loot_minutes?: number
  resource_minutes?: number
  junk_pile_minutes?: number
  npc_minutes?: number
  vehicle_minutes?: number
  protects_rest?: boolean
}

const rulesText = ({ lootMinutes, resourceMinutes, junkPileMinutes, npcMinutes, vehicleMinutes, protect }: MapRules) => `crates and barrels come back after ${lootMinutes} min, trees, ore and plants after ${resourceMinutes}, junk piles after ${junkPileMinutes}, NPCs and animals after ${npcMinutes}, vehicles after ${vehicleMinutes} (0 is never). Doors, lights, furniture and the like ${protect ? 'can’t be damaged or picked up' : 'can be damaged and picked up'}`

export async function setRules(desk: Desk, input: RulesInput): Promise<Answer> {
  const { document, step } = desk
  const old = itemsOf(desk).find((x) => x.kind === 'rules')
  const now: MapRules = old ?? RULES
  const next: Extract<LogicItem, { kind: 'rules' }> = {
    key: old?.key ?? document.nextKey(),
    kind: 'rules',
    lootMinutes: input.loot_minutes ?? now.lootMinutes,
    resourceMinutes: input.resource_minutes ?? now.resourceMinutes,
    junkPileMinutes: input.junk_pile_minutes ?? now.junkPileMinutes,
    npcMinutes: input.npc_minutes ?? now.npcMinutes,
    vehicleMinutes: input.vehicle_minutes ?? now.vehicleMinutes,
    protect: input.protects_rest ?? now.protect,
  }
  await step(AI_STEPS.rules, function* () {
    document.change('logic', [next])
  })
  return { text: `For what is placed on the map: ${rulesText(next)}.` }
}

export const zoneLine = (zone: MapZone) => {
  const { key, name, shape, position, radius, size, nodes, bottom, top, rules, radiation, comfort, temperature, npcs, target, targetSeconds } = zone
  const extent = shape === 'sphere' ? `ball with a radius of ${round(radius)} m` : `${shape === 'box' ? `box of ${round(size[0])} x ${round(size[1])} m` : `outline with ${nodes.length} corners`}, from ${round(bottom)} to ${round(top)} m`
  const effects = [
    ...rules,
    ...(radiation ? [`radiation ${radiation}`] : []),
    ...(comfort ? [`comfort ${comfort}`] : []),
    ...(temperature === null ? [] : [`${temperature} °C`]),
    ...(npcs ? [`${npcs.count} ${npcId(npcs.prefab)}`] : []),
    ...(target ? [`leads to “${target}” after ${round(targetSeconds)} s`] : []),
  ]
  return `key ${key} | “${name}” | ${extent} at ${spot(position)} | ${effects.join(', ') || 'no rules'}`
}

export async function listLogic(desk: Desk): Promise<Answer> {
  const { document } = desk
  const items = itemsOf(desk)
  const of = <K extends LogicItem['kind']>(kind: K) => items.filter((x): x is Extract<LogicItem, { kind: K }> => x.kind === kind)
  const parts: string[] = []
  const add = (title: string, lines: string[]) => lines.length && parts.push(`${title}:\n${lines.slice(0, NAMED).join('\n')}${lines.length > NAMED ? `\nand ${lines.length - NAMED} more` : ''}`)
  const [loot, shops, options] = [of('loot'), of('shop'), of('options').filter((x) => !isEmpty(x))]
  if (loot.length || shops.length) await readyItems()
  const holders = (kind: 'loot' | 'shop', name: string) => {
    const keys = options.filter((x) => x[kind] === name).map((x) => x.object)
    return keys.length ? `in key ${keys.slice(0, 20).join(', ')}${keys.length > 20 ? ` and ${keys.length - 20} more` : ''}` : 'not used by anything'
  }
  const objectName = (key: number) => {
    const object = document.objects.get(key)
    return `key ${key}${object ? ` ${nameOf(desk, object)}` : ''}`
  }
  add('Loot lists', loot.map((x) => `key ${x.key} | “${x.name}” | ${lootLine(x)} | ${holders('loot', x.name)}`))
  add('Shops', shops.map((x) => `key ${x.key} | “${x.name}” | ${x.orders.map(orderText).join(', ')} | ${holders('shop', x.name)}`))
  add('Wires', of('wire').map((x) => `key ${x.key} | ${objectName(x.from)}, output ${x.output + 1}, to ${objectName(x.to)}, input ${x.input + 1}`))
  add('Ship route', of('cargo').map((x) => `key ${x.key} | ${Math.round(lengthOf([...x.nodes, x.nodes[0]]))} m around`))
  add('Bradley patrols', of('bradley').map((x) => `key ${x.key} | “${x.name}” | ${Math.round(lengthOf(x.nodes))} m, ${x.isLoop ? 'a loop' : 'back and forth'} | begins at ${spot(x.nodes[0])}`))
  add('Zones', of('zone').map(zoneLine))
  if (options.length) parts.push(`${counted(options.length, 'object has', 'objects have')} settings of their own: key ${options.slice(0, NAMED).map((x) => x.object).join(', ')}${options.length > NAMED ? ' and more' : ''}. read_objects tells which.`)
  const [rules] = of('rules')
  parts.push(`Rules: ${rulesText(rules ?? RULES)}.`)
  return { text: parts.join('\n') }
}

/** What can be taken away here. The rest belongs to objects, or to the person. */
const REMOVED = ['wire', 'loot', 'shop', 'cargo', 'bradley', 'zone', 'rules']

export async function removeLogic(desk: Desk, { keys }: { keys: number[] }): Promise<Answer> {
  const { document, step } = desk
  const items = itemsOf(desk)
  const wanted = new Set(keys)
  const found = items.filter((x) => wanted.has(x.key) && REMOVED.includes(x.kind))
  if (!found.length) throw new Refusal('There is no wire, list, shop, route, patrol or zone with these keys. list_logic gives them.')
  // Whatever goes by the name of one of them has to forget it.
  const gone = (kind: string) => new Set(found.flatMap((x) => (x.kind === kind && 'name' in x ? [x.name] : [])))
  const [loot, shops, zones] = [gone('loot'), gone('shop'), gone('zone')]
  const freed = items.flatMap((x): LogicItem[] => {
    if (x.kind === 'options' && ((x.loot && loot.has(x.loot)) || (x.shop && shops.has(x.shop)))) return [{ ...x, loot: x.loot && loot.has(x.loot) ? undefined : x.loot, shop: x.shop && shops.has(x.shop) ? undefined : x.shop }]
    if (x.kind === 'npc' && x.loot && loot.has(x.loot)) return [{ ...x, loot: undefined }]
    if (x.kind === 'zone' && !wanted.has(x.key) && zones.has(x.target)) return [{ ...x, target: '' }]
    return []
  })
  await step(found.every((x) => x.kind === 'wire') ? AI_STEPS.wireGone : AI_STEPS.gone, function* () {
    document.change('logic', freed, found.map((x) => x.key))
  })
  const missed = wanted.size - found.length
  return { text: `Removed ${found.slice(0, NAMED).map((x) => ('name' in x ? `“${x.name}”` : x.kind === 'wire' ? `wire ${x.key}` : x.kind === 'cargo' ? 'the ship route' : 'the rules')).join(', ')}${found.length > NAMED ? ` and ${found.length - NAMED} more` : ''}.${freed.length ? ` ${counted(freed.length, 'thing that used it is', 'things that used them are')} as the game has them again.` : ''}${missed ? ` ${counted(missed, 'key is', 'keys are')} nothing that can be removed here.` : ''}` }
}
