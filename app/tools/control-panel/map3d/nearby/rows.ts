import { Bot, BrickWall, Car, CircleDashed, Container, Flame, Gift, Mountain, Package, PawPrint, Pickaxe, Skull, UserRound } from '@lucide/vue'
import type { Component } from 'vue'
import { itemNames } from '../../../map-editor/model/prefabs'
import { type LiveKind, type LiveVector, POSE } from '../../../server/live'
import { titleOf } from '../../entities/kinds'
import type { LiveEntity } from '../live/live-feed'
import { entityId, type Piece, pieceId, type ThingId } from './finder'

export interface Section {
  id: LiveKind | 'map'
  name: string
  /** What one of them is. */
  one: string
  icon: Component
  /** Until somebody opens or closes it. */
  isOpen: boolean
  /** Many of the same are one line, which opens. */
  isGrouped: boolean
}

/** What people look for first comes first. */
export const SECTIONS: Section[] = [
  { id: 'player', name: 'Players', one: 'Player', icon: UserRound, isOpen: true, isGrouped: false },
  { id: 'npc', name: 'NPCs', one: 'NPC', icon: Bot, isOpen: true, isGrouped: true },
  { id: 'animal', name: 'Animals', one: 'Animal', icon: PawPrint, isOpen: true, isGrouped: true },
  { id: 'vehicle', name: 'Vehicles', one: 'Vehicle', icon: Car, isOpen: true, isGrouped: false },
  { id: 'danger', name: 'Explosives and fire', one: 'Explosive or fire', icon: Flame, isOpen: true, isGrouped: true },
  { id: 'building', name: 'Building blocks', one: 'Building block', icon: BrickWall, isOpen: false, isGrouped: true },
  { id: 'deployed', name: 'Deployables', one: 'Deployable', icon: Container, isOpen: false, isGrouped: true },
  { id: 'loot', name: 'Crates and barrels', one: 'Crate or barrel', icon: Gift, isOpen: false, isGrouped: true },
  { id: 'item', name: 'Dropped items', one: 'Dropped item', icon: Package, isOpen: false, isGrouped: true },
  { id: 'corpse', name: 'Corpses and bags', one: 'Corpse or bag', icon: Skull, isOpen: false, isGrouped: true },
  { id: 'resource', name: 'Ores and plants', one: 'Ore or plant', icon: Pickaxe, isOpen: false, isGrouped: true },
  { id: 'other', name: 'Other entities', one: 'Other entity', icon: CircleDashed, isOpen: false, isGrouped: true },
]
export const MAP_SECTION: Section = { id: 'map', name: 'Models of the map', one: 'Model of the map', icon: Mountain, isOpen: false, isGrouped: true }

export interface Row {
  id: string
  depth: number
  name: string
  /** At the end of the line. */
  note: string
  title: string
  /** Of everything it opens. */
  count: number | null
  /** Null when there is nothing in it. */
  isOpen: boolean | null
  /** Starts one. */
  section: Section | null
  kind: Section['id']
  thing: ThingId | null
}

/** Up to this many of the same are listed one by one. */
const FEW = 2
/** Things on things on things. */
const DEEPEST = 8

const fileOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.prefab$/, '')
const names = new Map<string, string>()

export function nameOfPath(path: string) {
  let name = itemNames.value[path] ?? names.get(path)
  if (!name) names.set(path, (name = titleOf(fileOf(path))))
  return name
}

/** Building blocks and dropped items are called what they look like: their own prefab says less. */
export function nameOf({ person, look, shown }: LiveEntity) {
  const name = nameOfPath(look.kind === 'building' || look.kind === 'item' ? shown.path : look.path)
  // The game calls NPCs a number or just "Scientist". Only a name that a plugin gave says more than the prefab.
  if (!person?.name || (!person.steamId && (/^\d+$/.test(person.name) || name.toLowerCase().includes(person.name.toLowerCase())))) return name
  return person.name
}

/** How someone is, if there is anything to say. */
export function stateOf({ person, isDead, isWounded }: LiveEntity) {
  if (!person) return ''
  if (isDead) return 'Dead'
  if (isWounded) return 'Wounded'
  return person.pose.state & POSE.sleeping ? 'Asleep' : ''
}

export const metres = (far: number) => `${far < 10 ? far.toFixed(1) : Math.round(far).toLocaleString('en')} m`

interface Leaf {
  thing: ThingId
  name: string
  path: string
  position: LiveVector
  entity: LiveEntity | null
}

export interface Around {
  entities: ReadonlyMap<number, LiveEntity>
  pieces: Piece[]
  /** Metres from the camera, the same for as long as the order should stay. */
  farOf: (thing: ThingId, position: LiveVector) => number
  isOpen: (id: string, byDefault: boolean) => boolean
  /** Small letters. All of them have to be in a name, or in the path. */
  words: string[]
}

/** The list from top to bottom: sections by kind, the same things in one line, and below something what is attached to it. */
export function rowsOf({ entities, pieces, farOf, isOpen, words }: Around) {
  const rows: Row[] = []
  const attached = new Map<number, LiveEntity[]>()
  const bySection = new Map<Section['id'], Leaf[]>()
  const add = (id: Section['id'], leaf: Leaf) => {
    const list = bySection.get(id)
    if (list) list.push(leaf)
    else bySection.set(id, [leaf])
  }
  const matches = ({ name, path }: Leaf) => {
    if (!words.length) return true
    const text = `${name} ${path}`.toLowerCase()
    return words.every((x) => text.includes(x))
  }
  const leafOf = (entity: LiveEntity): Leaf => ({ thing: entityId(entity.id), name: nameOf(entity), path: entity.look.path, position: entity.place.position, entity })

  let count = 0
  for (const entity of entities.values()) {
    count++
    const holder = entity.parent && entities.has(entity.parent.id) ? entity.parent.id : null
    if (holder !== null) {
      const list = attached.get(holder)
      if (list) list.push(entity)
      else attached.set(holder, [entity])
    }
    // People are also listed among their own: nobody looks for them below a seat. Whoever searches finds everything.
    if (holder !== null && !entity.person && !words.length) continue
    const leaf = leafOf(entity)
    if (matches(leaf)) add(entity.look.kind, leaf)
  }
  for (const { key, path, position } of pieces) {
    const leaf: Leaf = { thing: pieceId(key), name: nameOfPath(path), path, position, entity: null }
    if (matches(leaf)) add('map', leaf)
  }

  function noteOf({ thing, position, entity }: Leaf, isInside: boolean) {
    const holder = !isInside && entity?.parent && entities.get(entity.parent.id)
    return [entity && stateOf(entity), holder && `on ${nameOf(topOf(holder))}`, !isInside && metres(farOf(thing, position))].filter(Boolean).join(' · ')
  }

  /** Someone sits in the boat, not in its seat. */
  function topOf(entity: LiveEntity) {
    for (let i = 0; i < DEEPEST; i++) {
      const next = entity.parent && entities.get(entity.parent.id)
      if (!next) break
      entity = next
    }
    return entity
  }

  function put(leaf: Leaf, kind: Section['id'], depth: number, above: string, isInside = false) {
    const id = `${above}>${leaf.thing}`
    const inside = (leaf.entity && attached.get(leaf.entity.id)) || []
    const canOpen = inside.length > 0 && depth < DEEPEST
    const isShown = canOpen && isOpen(id, false)
    rows.push({ id, depth, name: leaf.name, note: noteOf(leaf, isInside), title: leaf.path, count: canOpen ? inside.length : null, isOpen: canOpen ? isShown : null, section: null, kind, thing: leaf.thing })
    if (!isShown) return
    for (const x of inside.map(leafOf).sort((a, b) => a.name.localeCompare(b.name) || (a.thing < b.thing ? -1 : 1))) put(x, x.entity!.look.kind, depth + 1, id, true)
  }

  for (const section of [...SECTIONS, MAP_SECTION]) {
    const leaves = bySection.get(section.id)
    if (!leaves) continue
    const isShown = isOpen(section.id, section.isOpen || words.length > 0)
    rows.push({ id: section.id, depth: 0, name: section.name, note: '', title: '', count: leaves.length, isOpen: isShown, section, kind: section.id, thing: null })
    if (!isShown) continue
    leaves.sort((a, b) => farOf(a.thing, a.position) - farOf(b.thing, b.position))
    if (!section.isGrouped) {
      for (const x of leaves) put(x, section.id, 1, section.id)
      continue
    }
    // The closest one of each says where its line goes.
    const alike = new Map<string, Leaf[]>()
    for (const x of leaves) {
      const list = alike.get(x.name)
      if (list) list.push(x)
      else alike.set(x.name, [x])
    }
    for (const [name, list] of alike) {
      if (list.length <= FEW) {
        for (const x of list) put(x, section.id, 1, section.id)
        continue
      }
      const id = `${section.id}/${name}`
      const isGroupOpen = isOpen(id, false)
      rows.push({ id, depth: 1, name, note: metres(farOf(list[0].thing, list[0].position)), title: list[0].path, count: list.length, isOpen: isGroupOpen, section: null, kind: section.id, thing: null })
      if (isGroupOpen) for (const x of list) put(x, section.id, 2, id)
    }
  }
  return { rows, count }
}
