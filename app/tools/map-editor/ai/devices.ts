import { Vector3 } from 'three'
import type { PrefabFacts, Socket } from '../../rust-files/catalog'
import { AI_STEPS } from '../model/ai-steps'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { isBlockPath } from '../model/blocks'
import { abilitiesOf, areSame, SOCKET_KINDS } from '../model/entity-kinds'
import type { Connection, DeviceSettings, ObjectOptions, WireColor } from '../model/logic'
import type { MapObject } from '../model/objects'
import { matrixOf } from '../model/transform'
import type { CARDS, DOOR_ACTIONS, SettingName } from './definitions'
import { type Answer, counted, type Desk, filesOf, Refusal, round } from './desk'
import { itemOf, readyItems, stockText } from './goods'
import { byKeys, nameOf, readSizes } from './things'

interface Known {
  object: MapObject
  path: string
  facts: PrefabFacts | null
  can: ReturnType<typeof abilitiesOf>
}

async function knownOf(desk: Desk, object: MapObject): Promise<Known> {
  const { editor } = desk
  const path = editor.prefabs.pathOf(object.prefab) ?? ''
  const facts = path ? await editor.factsOf(path) : null
  return { object, path, facts, can: abilitiesOf(facts) }
}

const isA = (kind: RegExp) => ({ facts }: Known) => !!facts?.scripts.some((x) => kind.test(x))
const isCard = isA(/^CardReader$/)
const isController = isA(/DoorManipulator$/)
const isTurret = isA(/^AutoTurret$/)
const isElevator = isA(/^Elevator$/)
const CARD_LEVELS: (typeof CARDS)[number][] = ['green', 'blue', 'red']
const DOOR_NUMBERS: (typeof DOOR_ACTIONS)[number][] = ['close', 'open', 'toggle']

type Value = string | number | boolean

interface Setting {
  fits: (known: Known) => boolean
  /** Settings of devices are kept apart from those that anything can have. */
  key: keyof ObjectOptions | { device: keyof DeviceSettings }
  /** What is kept, where that isn't what the AI says. */
  names?: readonly string[]
  first?: number
  /** Only the next Carbon does something with it. */
  isNext?: boolean
}

const SETTINGS: Record<SettingName, Setting> = {
  is_on: { key: 'isOn', fits: ({ can }) => can.starts },
  runs_without_power: { key: 'isPowered', fits: ({ can }) => can.powered },
  is_invincible: { key: 'isInvincible', fits: ({ can }) => can.breaks },
  is_locked: { key: 'isLocked', fits: ({ can }) => can.locked },
  code: { key: 'code', fits: ({ can }) => can.code },
  skin: { key: 'skin', fits: ({ path, facts }) => !!facts?.entity && !isBlockPath(path) },
  respawn_minutes: { key: 'respawnMinutes', fits: ({ can }) => can.returns },
  loot: { key: 'loot', fits: ({ can }) => can.holds },
  shop: { key: 'shop', fits: ({ can }) => can.isShop },
  health: { key: 'health', isNext: true, fits: ({ can }) => can.breaks && !can.isNpc },
  card: { key: { device: 'level' }, names: CARD_LEVELS, first: 1, isNext: true, fits: isCard },
  seconds: { key: { device: 'seconds' }, isNext: true, fits: isA(/^(CardReader|PressButton|(Custom)?TimerSwitch)$/) },
  door_action: { key: { device: 'action' }, names: DOOR_NUMBERS, isNext: true, fits: isController },
  frequency: { key: { device: 'frequency' }, isNext: true, fits: isA(/^RF(Broadcaster|Receiver)$/) },
  branch_power: { key: { device: 'branch' }, isNext: true, fits: isA(/^ElectricalBranch$/) },
  counts_to: { key: { device: 'target' }, isNext: true, fits: isA(/^PowerCounter$/) },
  camera_name: { key: { device: 'identifier' }, isNext: true, fits: isA(/^CCTV_RC$/) },
  phone_name: { key: { device: 'phoneName' }, isNext: true, fits: isA(/^Telephone$/) },
  weapon: { key: { device: 'weapon' }, isNext: true, fits: isTurret },
  has_endless_ammo: { key: { device: 'endlessAmmo' }, isNext: true, fits: isTurret },
  is_peacekeeper: { key: { device: 'peacekeeper' }, isNext: true, fits: isTurret },
  floor: { key: { device: 'floor' }, isNext: true, fits: isElevator },
  is_top_floor: { key: { device: 'isTop' }, isNext: true, fits: isElevator },
}
const NAMES = (Object.keys(SETTINGS) as SettingName[]).filter((x) => HAS_NEXT_CARBON || !SETTINGS[x].isNext)

const readSetting = (options: ObjectOptions, { key, names, first = 0 }: Setting) => {
  const value = typeof key === 'object' ? options.device?.[key.device] : options[key]
  return names && typeof value === 'number' ? names[value - first] : value
}

function writeSetting(options: ObjectOptions, { key, names, first = 0 }: Setting, wanted: Value | undefined): ObjectOptions {
  const value = names && wanted !== undefined ? names.indexOf(wanted as string) + first : wanted
  if (typeof key !== 'object') return { ...options, [key]: value }
  const device = { ...options.device, [key.device]: value }
  return { ...options, device: Object.values(device).some((x) => x !== undefined) ? device : undefined }
}

/** Whether anything is set in there. */
export const isEmpty = ({ key: _key, kind: _kind, object: _object, ...rest }: ObjectOptions) => Object.values(rest).every((x) => x === undefined)

const wiresIn = ({ document }: Desk) => [...document.logic.values()].filter((x): x is Connection => x.kind === 'wire')

/** What a socket is called. Many have no name in the game. */
const socketName = (socket: Socket, i: number) => socket.name || `${i + 1}`

/** Whether the game has skins for it. */
const takesSkins = async (desk: Desk, path: string) => !!(await filesOf(desk).skinTypes(path).catch(() => null))?.length

/** The game takes the closest door that is within this of a controller (m). */
const DOOR_REACH = 1
/** No door is larger than this (m). */
const DOOR_MOST = 12

/** Which door a controller works: nothing tells the game but where it stands. */
async function doorOf(desk: Desk, controller: MapObject) {
  const { editor, view } = desk
  const [x, , z] = controller.position
  const all = await Promise.all((view.near?.around(x, z, DOOR_MOST) ?? []).map((object) => knownOf(desk, object)))
  const doors = all.filter(({ facts }) => facts?.opens)
  await readSizes(desk, doors.map((door) => door.path))
  const at = new Vector3(...controller.position)
  const near = doors.flatMap(({ object, path }) => {
    const box = editor.boxOf(path)
    if (!box || box.isEmpty()) return []
    const matrix = matrixOf(object)
    return [{ object, away: box.clampPoint(at.clone().applyMatrix4(matrix.clone().invert()), new Vector3()).applyMatrix4(matrix).distanceTo(at), far: at.distanceTo(new Vector3(...object.position)) }]
  })
  const reached = near.filter((door) => door.away <= DOOR_REACH).sort((a, b) => a.far - b.far)
  if (reached.length) return `works the door key ${reached[0].object.key} (${nameOf(desk, reached[0].object)}), ${round(reached[0].away)} m away`
  const [next] = near.sort((a, b) => a.away - b.away)
  return `works no door, as none is within ${DOOR_REACH} m of it${next ? `. The closest is key ${next.object.key}, ${round(next.away)} m away` : ''}`
}

export async function readObjects(desk: Desk, { keys }: { keys: number[] }): Promise<Answer> {
  const { document, editor } = desk
  filesOf(desk)
  const found = [...new Set(keys)].flatMap((x) => document.objects.get(x) ?? [])
  if (!found.length) throw new Refusal('There are no objects with these keys. list_objects gives them.')
  const wires = wiresIn(desk)
  const other = (key: number) => {
    const object = document.objects.get(key)
    return `key ${key} ${object ? nameOf(desk, object) : 'that is gone'}`
  }
  // Many crates are the same: what they hold is said once.
  const told = new Map<string, number>()
  for (const x of found) if (!told.has(editor.prefabs.pathOf(x.prefab) ?? '')) told.set(editor.prefabs.pathOf(x.prefab) ?? '', x.key)
  const texts = await Promise.all(found.map(async (object) => {
    const known = await knownOf(desk, object)
    const { facts, can, path } = known
    const lines = [`key ${object.key} | ${path || nameOf(desk, object)} | ${object.position.map(round).join(', ')}`]
    if (isBlockPath(path)) return [...lines, facts?.entity ? `  A block players build with${HAS_NEXT_CARBON ? '' : ', which is twigs on a server'}. For buildings of a map use those in assets/content/building/parts/static/.` : '  Only scenery: how one of the blocks players build with looks.'].join('\n')
    if (!facts?.entity) return [...lines, '  Only scenery: there is nothing to set or connect.'].join('\n')
    const sockets = (list: Socket[] = [], side: 'from' | 'to') => list.map((socket, i) => {
      const wire = wires.find((x) => x[side] === object.key && (side === 'from' ? x.output : x.input) === i)
      return `“${socketName(socket, i)}” (${SOCKET_KINDS[socket.type] ?? 'unknown'}${wire ? `, ${side === 'from' ? 'to' : 'from'} ${other(side === 'from' ? wire.to : wire.from)}` : ', free'})`
    })
    if (facts.inputs?.length) lines.push(`  inputs: ${sockets(facts.inputs, 'to').join('; ')}`)
    if (facts.outputs?.length) lines.push(`  outputs: ${sockets(facts.outputs, 'from').join('; ')}`)
    const hasSkins = SETTINGS.skin.fits(known) && await takesSkins(desk, path)
    const settings = NAMES.filter((x) => (x === 'skin' ? hasSkins : SETTINGS[x].fits(known)))
    const options = editor.optionsOf(object.key)
    if (settings.length) lines.push(`  can be set: ${settings.map((x) => {
      const value = options && readSetting(options, SETTINGS[x])
      return value === undefined || value === null ? x : `${x} (now ${value})`
    }).join(', ')}`)
    if (isCard(known)) lines.push(`  takes the ${CARD_LEVELS[(options?.device?.level ?? 1) - 1]} keycard, and gives power for ${options?.device?.seconds ?? 10} seconds then`)
    if (isController(known)) lines.push(`  ${await doorOf(desk, object)}`)
    if (can.holds || can.isShop) lines.push(`  ${options?.loot || options?.shop ? 'by itself it would have' : 'has now'}: ${told.get(path) === object.key ? await stockText(desk, path) : `the same as key ${told.get(path)}`}`)
    return lines.join('\n')
  }))
  const gone = new Set(keys).size - found.length
  return { text: `${texts.join('\n')}${gone ? `\n${counted(gone, 'key belongs', 'keys belong')} to nothing.` : ''}` }
}

interface WireInput {
  from: number
  output?: string
  to: number
  input?: string
  color?: WireColor
}

/** Which socket is meant, by its name or number. */
function socketBy(desk: Desk, { object, facts }: Known, side: 'inputs' | 'outputs', wanted: string) {
  const list = facts?.[side] ?? []
  const word = wanted.trim().toLowerCase()
  const at = list.findIndex((x) => x.name.toLowerCase() === word)
  if (at >= 0) return at
  const number = Number(word) - 1
  if (Number.isInteger(number) && list[number]) return number
  throw new Refusal(`key ${object.key} (${nameOf(desk, object)}) has no ${side.slice(0, -1)} “${wanted}”. It has: ${list.map((x, i) => `“${socketName(x, i)}”`).join(', ') || 'none'}.`)
}

export async function connectObjects(desk: Desk, { wires: wanted }: { wires: WireInput[] }): Promise<Answer> {
  const { document, step } = desk
  filesOf(desk)
  const { found } = byKeys(desk, wanted.flatMap((x) => [x.from, x.to]))
  const known = new Map(await Promise.all(found.map(async (x) => [x.key, await knownOf(desk, x)] as const)))
  const standing = wiresIn(desk)
  const cut = new Map<number, Connection>()
  const put: Connection[] = []
  const texts: string[] = []
  for (const { from, output, to, input, color = 'Yellow' } of wanted) {
    const [a, b] = [from, to].map((key) => {
      const one = known.get(key)
      if (!one) throw new Refusal(`key ${key} isn’t there, or the person locked or hid it. Nothing was connected.`)
      return one
    })
    if (from === to) throw new Refusal(`key ${from} can’t be connected to itself. Nothing was connected.`)
    const names = [nameOf(desk, a.object), nameOf(desk, b.object)]
    const [outputs, inputs] = [a.facts?.outputs ?? [], b.facts?.inputs ?? []]
    if (!outputs.length) throw new Refusal(`key ${from} (${names[0]}) has no outputs. Nothing was connected.`)
    if (!inputs.length) throw new Refusal(`key ${to} (${names[1]}) has no inputs. Nothing was connected.`)
    const now = [...standing.filter((x) => !cut.has(x.key)), ...put]
    const isFree = (side: 'from' | 'to', key: number, i: number) => !now.some((x) => x[side] === key && (side === 'from' ? x.output : x.input) === i)
    const [outs, ins] = [output === undefined ? outputs.map((_, i) => i) : [socketBy(desk, a, 'outputs', output)], input === undefined ? inputs.map((_, i) => i) : [socketBy(desk, b, 'inputs', input)]]
    const pairs = outs.flatMap((o) => ins.map((i) => ({ o, i }))).filter(({ o, i }) => areSame(outputs[o].type, inputs[i].type))
    if (!pairs.length) throw new Refusal(`Nothing goes from key ${from} (${names[0]}) to key ${to} (${names[1]}): one side is ${SOCKET_KINDS[outputs[outs[0]].type]} and the other ${SOCKET_KINDS[inputs[ins[0]].type]}. Nothing was connected.`)
    // What was named is meant, also when something is there. What wasn't goes where there is room.
    const pair = pairs.find(({ o, i }) => (output !== undefined || isFree('from', from, o)) && (input !== undefined || isFree('to', to, i)))
    if (!pair) throw new Refusal(`key ${isFree('from', from, pairs[0].o) ? to : from} has no free socket left. Name the one to use, and what is there now gets replaced. Nothing was connected.`)
    const { o, i } = pair
    for (const x of now) {
      if (!(x.from === from && x.output === o) && !(x.to === to && x.input === i)) continue
      if (put.includes(x)) put.splice(put.indexOf(x), 1)
      else cut.set(x.key, x)
    }
    put.push({ key: document.nextKey(), kind: 'wire', from, output: o, to, input: i, color, points: [] })
    texts.push(`key ${from} ${names[0]} “${socketName(outputs[o], o)}” to key ${to} ${names[1]} “${socketName(inputs[i], i)}”`)
  }
  await step(AI_STEPS.wire, function* () {
    document.change('logic', put, [...cut.keys()])
  })
  const controllers = [...new Set(put.map((x) => x.to))].flatMap((x) => (isController(known.get(x)!) ? [known.get(x)!.object] : []))
  for (const x of controllers) texts.push(`key ${x.key} ${nameOf(desk, x)} ${await doorOf(desk, x)}.`)
  return { text: `Connected ${counted(put.length, 'wire')}:\n${texts.join('\n')}${cut.size ? `\n${counted(cut.size, 'wire that was', 'wires that were')} in the same sockets ${cut.size === 1 ? 'is' : 'are'} gone: each takes one.` : ''}` }
}

type SettingsInput = { keys: number[]; clears?: SettingName[] } & Partial<Record<SettingName, Value>>

export async function setObjects(desk: Desk, { keys, clears = [], ...wanted }: SettingsInput): Promise<Answer> {
  const { document, editor, step } = desk
  filesOf(desk)
  const names = NAMES.filter((x) => wanted[x] !== undefined || clears.includes(x))
  if (!names.length) throw new Refusal('Say what to set. read_objects tells what each object can have.')
  if (wanted.code !== undefined && !/^\d{4}$/.test(String(wanted.code))) throw new Refusal('A code has four digits.')
  if (wanted.skin !== undefined && !/^\d{1,20}$/.test(String(wanted.skin))) throw new Refusal('A skin is the number it has in the Steam Workshop.')
  for (const kind of ['loot', 'shop'] as const) {
    const name = wanted[kind]
    if (name !== undefined && ![...document.logic.values()].some((x) => x.kind === kind && x.name === name)) throw new Refusal(`There is no ${kind === 'loot' ? 'loot list' : 'shop'} “${name}”. Make it with set_${kind} first.`)
  }
  if (wanted.weapon !== undefined) {
    await readyItems()
    wanted.weapon = itemOf(String(wanted.weapon)).ShortName
  }
  const { found, note } = byKeys(desk, keys)
  const all = await Promise.all(found.map((x) => knownOf(desk, x)))
  const skinned = new Set<string>()
  if (names.includes('skin')) for (const path of new Set(all.map((x) => x.path))) if (await takesSkins(desk, path)) skinned.add(path)
  const misfits = new Map<SettingName, MapObject[]>()
  const put: ObjectOptions[] = []
  const done = new Map<SettingName, number>()
  for (const known of all) {
    const { object } = known
    const before = editor.optionsOf(object.key)
    let options: ObjectOptions = before ?? { key: document.nextKey(), kind: 'options', object: object.key }
    let isChanged = false
    for (const name of names) {
      if (!SETTINGS[name].fits(known) || (name === 'skin' && !skinned.has(known.path))) {
        if (!clears.includes(name)) misfits.get(name)?.push(object) ?? misfits.set(name, [object])
        continue
      }
      options = writeSetting(options, SETTINGS[name], clears.includes(name) ? undefined : wanted[name])
      done.set(name, (done.get(name) ?? 0) + 1)
      isChanged = true
    }
    if (isChanged) put.push(options)
  }
  const doubts = [...misfits].map(([name, objects]) => `“${name}” doesn’t fit ${objects.slice(0, 10).map((x) => `key ${x.key} (${nameOf(desk, x)})`).join(', ')}${objects.length > 10 ? ` and ${objects.length - 10} more` : ''}.`)
  if (!put.length) throw new Refusal(`Nothing was set. ${doubts.join(' ')} read_objects tells what each can have.`)
  await step(AI_STEPS.options, function* () {
    document.change('logic', put.filter((x) => !isEmpty(x)), put.filter(isEmpty).map((x) => x.key).filter((x) => document.logic.has(x)))
  })
  if (wanted.skin !== undefined) editor.skins.want(String(wanted.skin))
  return { text: `${[...done].map(([name, count]) => (clears.includes(name) ? `Left ${name} to the game for ${counted(count, 'object')}` : `Set ${name} on ${counted(count, 'object')}`)).join('. ')}.${doubts.length ? `\n${doubts.join('\n')}` : ''}${note}` }
}
