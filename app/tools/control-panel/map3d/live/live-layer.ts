import * as THREE from 'three'
import { ENTITY_FLAGS, PROJECTILE } from '../../../server/live'
import type { AssetClient } from '../../../rust-files/client'
import { isDoorPath } from '../render/doors'
import type { EffectLayer } from '../render/effect-layer'
import type { MapScene } from '../render/map-scene'
import type { PlacedPrefabs } from '../render/placed-prefabs'
import type { PropLoader } from '../render/prop-loader'
import type { Shapes } from '../render/shapes'
import { LiveAnimals } from './animals'
import { BlockParts } from './block-parts'
import { LiveBoxes, matrixOf } from './boxes'
import { Bullets } from './bullets'
import { LiveClock } from './clock'
import { lieDown, reachOf } from './kinds'
import type { LiveEffect, LiveEntity, LiveFeed } from './live-feed'
import type { LiveSkins } from './live-skins'
import { DUST, FLAME, markOf, Marks, SHOT } from './marks'
import { type LiveServer, Missing } from './missing'
import { LiveMovers } from './movers'
import { Noises } from './noises'
import { OnMap } from './on-map'
import { OpenDoors } from './open-doors'
import { LivePeople } from './people'
import { Poses } from './poses'
import { EntityStates } from './states'
import { LiveStills } from './stills'
import type { Place } from './track'
import { Voices } from './voices'

/** Who draws something. 'map': the map has it already. */
type Drawer = 'person' | 'animal' | 'mover' | 'door' | 'still' | 'map'

interface Thing {
  entity: LiveEntity
  drawer: Drawer | null
  /** Its key on the map, if that has it as well. */
  key: number | null
  /** It has no way to stand open. */
  isStuck: boolean
}

/** What didn't move for this long goes to what stands still (ms). Animals go on in a moment, and things that were dropped don't. */
const REST = 8000
const REST_OF: Partial<Record<LiveEntity['look']['kind'], number>> = { animal: 30_000, npc: 30_000, vehicle: 15_000, item: 3000 }
/** Whether they rest is looked at this often (ms). */
const SETTLE_EVERY = 500
/** So many new things a frame are put where they belong, and no more than fit in this much time (ms). Else a full base would hold up the picture. */
const PLACE_TIME = 3
/** Walls that came or went are in the way of who walks this much later (ms). */
const SOLID_EVERY = 1200
/** Fire gets another flame this often (ms), and so many fires have any, up to this far (m). */
const FLAME_EVERY = 110
const MOST_FIRES = 40
const FIRE_RANGE = 200
/** The server had what was moved here for this long and says something else: then that counts (ms). */
const HELD_FOR = 1500
/** Pictures don't wait for what isn't there after nothing more came for this long (ms). */
const GIVE_UP = 15_000
/** Puffs of what is destroyed are as large as it is, up to this (m). */
const LARGEST_PUFF = 3

/** What belongs to the game's files that are open now. */
export interface LiveFiles {
  client: AssetClient
  loader: PropLoader
  shapes: Shapes
  placed: PlacedPrefabs
  effects: EffectLayer
}

const position = new THREE.Vector3()
const rotation = new THREE.Quaternion()

/**
 * Draws what a feed has: what is on the server around the camera, or was when it was recorded. Everything begins as something that
 * stands still, which costs nothing, and is only drawn by itself while it moves. Whoever draws something goes on until the next one shows it.
 */
export class LiveLayer {
  private readonly things = new Map<number, Thing>()
  private readonly clock = new LiveClock()
  private readonly poses = new Poses()
  private readonly people: LivePeople
  /** Of what stands still, and of what moves. */
  private readonly boxes = [new LiveBoxes('Live boxes'), new LiveBoxes('Live boxes that move')] as const
  private readonly bullets = new Bullets()
  private readonly marks = new Marks()
  private stills!: LiveStills
  private movers!: LiveMovers
  private animals: LiveAnimals | null = null
  private doors: OpenDoors | null = null
  private onMap: OnMap | null = null
  private missing: Missing | null = null
  private noises: Noises | null = null
  /** Of someone who just came into view nobody knows yet where they are drawn. */
  private readonly voices = new Voices((id) => this.people.mouthOf(id) ?? this.feed.entities.get(id)?.place.position ?? null)
  private states: EntityStates | null = null
  private effects: EffectLayer | null = null
  /** What has to be looked at in the next frames, and whether the news about it came with others or by itself. */
  private readonly waiting = new Set<number>()
  private readonly swinging = new Set<number>()
  /** What moved since the last frame, and wasn't on its way before. */
  private readonly woken = new Set<number>()
  /** What somebody moves in this page. `given` is the scale the server says, and `until` when it is let go of at the latest. */
  private readonly held = new Map<number, { scale: number; given: number; until: number }>()
  private settled = 0
  private flamed = 0
  private solid = { version: 0, at: 0 }
  /** How much time went by since the last frame, while it only does as `pass` says (s). */
  private passed: number | null = null
  private left = { count: 0, since: 0 }
  private readonly stopListening: () => void

  constructor(
    private readonly scene: MapScene,
    readonly feed: LiveFeed,
    private readonly server: LiveServer,
    readonly skins: LiveSkins
  ) {
    this.people = new LivePeople(scene, this.poses, (id) => feed.entities.get(id), (id) => this.voices.isTalking(id))
    for (const x of [this.boxes[0].group, this.boxes[1].group, this.bullets.mesh, this.marks.group]) scene.root.add(x)
    this.setFiles(null)
    this.stopListening = feed.listen({
      onStart: this.startOver,
      onAdded: this.add,
      onChanged: this.change,
      onMoved: this.move,
      onGone: (entity, end) => {
        if (end === 'destroyed') this.breakDown(entity)
        this.remove(entity.id, end !== 'left')
      },
      onJump: this.jump,
      onEffect: this.play,
      onActed: ({ id }, act) => this.animals?.tell(id, act, this.clock.stamp()),
      onVoice: ({ id }, data) => this.voices.hear(id, data),
    })
    skins.onFound = this.dress
    scene.isExtraMoving = () => this.isMoving
    scene.movingThings = () => this.movers.solids()
    for (const entity of feed.entities.values()) this.add(entity)
  }

  /** Something moves close enough to be looked at. */
  private get isMoving() {
    return this.people.isMoving || !!this.animals?.isMoving || this.movers.isMoving || !!this.doors?.isMoving || this.bullets.isMoving || this.marks.isMoving
  }

  /** Everything stays as it is, in the middle of a step or a swing, but for the time that `pass` gives it. */
  freeze(isFrozen: boolean) {
    this.passed = isFrozen ? 0 : null
    this.clock.freeze(isFrozen)
    this.voices.isMuted = isFrozen
    if (isFrozen) this.voices.hush()
  }

  pass(seconds: number) {
    if (this.passed === null) return
    this.passed += seconds
    this.clock.pass(seconds * 1000)
  }

  /** How fast what the feed gets goes by, as demos have their own speed. */
  setSpeed(speed: number) {
    this.voices.setSpeed(speed)
  }

  /** For pictures: nobody has a name over them, and there are no boxes for what has no model, unless nothing has one. */
  setTidy(isTidy: boolean) {
    this.people.showNames(!isTidy)
    for (const { group } of this.boxes) group.visible = !isTidy || !this.onMap
    this.isTidy = isTidy
  }

  private isTidy = false

  /** Nothing is on its way into the picture anymore, or what is won't come. */
  get isSettled() {
    const { waiting, stills, movers, animals, doors, people, states, skins } = this
    const count = waiting.size + stills.left + movers.left + (animals?.left ?? 0) + (doors?.left ?? 0) + (states?.left ?? 0) + Number(people.isDressing) + Number(!!this.onMap && skins.isLooking)
    const now = performance.now()
    if (count !== this.left.count) this.left = { count, since: now }
    return !count || now - this.left.since > GIVE_UP
  }

  /** The game's files were opened or closed, or another map came: all of it is drawn anew. */
  setFiles(files: LiveFiles | null) {
    this.letGo()
    const { scene, poses, skins } = this
    if (files) skins.use(files.client)
    const parts = files && new BlockParts(files.client, this.arrangeAll)
    const states = (this.states = files && new EntityStates(files.client, this.arrangeAll))
    this.effects = files?.effects ?? null
    const piecesOf = (entity: LiveEntity) => parts?.piecesOf(entity, skins.lookOf(entity, states!.pathOf(entity))) ?? [{ path: entity.shown.path, at: null }]
    this.stills = new LiveStills(scene, files?.loader ?? null, this.boxes[0], piecesOf, (id) => this.shown(id, 'still'))
    this.movers = new LiveMovers(scene.root, poses, files?.shapes ?? null, this.boxes[1], () => scene.environment.movingShadows, piecesOf, (id) => this.shown(id, 'mover'))
    this.people.setFiles(files?.client ?? null, files?.loader ?? null)
    if (files) {
      const noises = (this.noises = new Noises(files.client))
      this.onMap = new OnMap(files.placed)
      this.missing = new Missing(files.placed, this.onMap, this.server)
      this.animals = new LiveAnimals(scene, poses, files.client, files.shapes, (x) => states!.pathOf(x), (id) => this.waiting.add(id), (id) => this.shown(id, 'animal'))
      this.doors = new OpenDoors(scene, poses, files.client, files.shapes, this.lookOf, (sounds, at) => this.passed === null && noises.play(sounds, at), (id) => this.shown(id, 'door'), (id, isForGood) => {
        const thing = this.things.get(id)
        if (!thing) return
        thing.isStuck ||= isForGood
        // While it swung it was the one to draw it.
        this.arrange(thing)
      })
      for (const path of files.placed.paths) this.onMap.add(files.placed.keysOf(path))
    }
    for (const [id, thing] of this.things) {
      Object.assign(thing, { drawer: null, key: null, isStuck: false })
      this.waiting.add(id)
    }
    this.setTidy(this.isTidy)
  }

  /** What moves right now, for whoever draws its fire and smoke. */
  emitting() {
    return this.movers.emitting()
  }

  /** What a skin is made of turned out, or what the flags change about a prefab. */
  private readonly arrangeAll = (path: string) => {
    for (const [id, { entity }] of this.things) if (entity.shown.path === path) this.waiting.add(id)
  }

  /** A skin was found. */
  private readonly dress = (skin: string) => {
    for (const [id, { entity }] of this.things) if (entity.skin === skin) this.waiting.add(id)
  }

  /** The prefab with the skin it has, whatever its flags change about it. */
  readonly lookOf = (entity: LiveEntity) => this.skins.lookOf(entity, entity.shown.path)

  /** What the files gave goes back. */
  private letGo() {
    this.leaveMap()
    this.stills?.dispose()
    this.movers?.dispose()
    this.animals?.dispose()
    this.doors?.dispose()
    this.onMap?.dispose()
    this.noises?.dispose()
    this.animals = this.doors = this.onMap = this.missing = this.noises = this.states = this.effects = null
  }

  /** The map shows by itself again what is where it has it. */
  private leaveMap() {
    for (const thing of this.things.values()) {
      if (thing.key !== null) this.onMap?.leave(thing.key, thing.entity)
      thing.key = null
    }
  }

  /** More of the map came, which can have what is drawn here already. */
  onPlaced(keys: number[]) {
    if (!this.onMap || !keys.length) return
    this.onMap.add(keys)
    for (const [id, thing] of this.things) if (thing.key === null && !thing.entity.person) this.waiting.add(id)
  }

  /** Whether a thing of the map is drawn here instead. */
  isTaken(key: number) {
    return this.onMap?.isHidden(key) ?? false
  }

  /** The things of the map that are entities, whoever draws them. */
  keysOnMap() {
    const keys = new Set<number>()
    for (const { key } of this.things.values()) if (key !== null) keys.add(key)
    return keys
  }

  /** Where something is in the picture right now. Read it before asking for the next one: the object is used again. */
  placeOf(id: number) {
    return this.poses.at(id, this.clock.time)
  }

  /** Which way a person looks (degrees), as they don't turn with their place. Null for everything else. */
  yawOf(id: number) {
    return this.feed.entities.get(id)?.person ? (this.poses.gazeOf(id, this.clock.time)?.yaw ?? 0) : null
  }

  /** Whether the picture of the map has it, and not only what is drawn for what moves. */
  isStill(id: number) {
    const thing = this.things.get(id)
    return thing?.drawer === 'map' || (thing?.drawer === 'still' && !this.movers.has(id) && !this.boxes[0].has(id))
  }

  /** It is drawn by itself, and gone from the picture of the map or about to be. */
  isLifted(id: number) {
    return this.things.get(id)?.drawer !== 'still' && !this.stills.has(id)
  }

  /** Somebody here has it, or just did. */
  isHeld(id: number) {
    return this.held.has(id)
  }

  /** While somebody moves something with the tools it is where they have it, however late the server is. */
  hold(id: number, place: Place, scale: number, yaw: number | null) {
    const entity = this.things.get(id)?.entity
    if (!entity) return
    const held = this.held.get(id)
    this.held.set(id, { scale, given: held?.given ?? entity.scale, until: Infinity })
    entity.scale = scale
    this.poses.hold(id, place, yaw, performance.now())
    this.wake(id)
  }

  /** The size that something held has on the server by now. */
  setScale(id: number, scale: number) {
    const held = this.held.get(id)
    if (held) held.given = scale
  }

  /** It stays there until the server says the same, or doesn't for a while. */
  release(ids: Iterable<number>) {
    for (const id of ids) {
      const held = this.held.get(id)
      if (!held) continue
      held.until = performance.now() + HELD_FOR
      this.poses.countNews(id)
    }
  }

  private letGoOfHeld(now: number) {
    for (const [id, { scale, given, until }] of this.held) {
      if (until === Infinity || (now < until && !(this.poses.hasArrived(id) && Math.abs(scale - given) < 0.005))) continue
      this.held.delete(id)
      this.things.get(id)!.entity.scale = given
      this.poses.letGo(id, now)
      this.wake(id)
    }
  }

  // What the feed tells. Nothing is drawn before the next frame.

  private readonly startOver = () => {
    for (const thing of this.things.values()) this.doors?.drop(thing.entity.id)
    this.leaveMap()
    this.things.clear()
    for (const x of [this.waiting, this.swinging, this.woken, this.held]) x.clear()
    this.poses.clear()
    this.stills.startOver()
    this.movers.clear()
    this.animals?.clear()
    this.people.clear()
    this.onMap?.startOver()
    this.missing?.startOver()
    this.voices.hush()
    this.bullets.clear()
    this.marks.clear()
  }

  private readonly add = (entity: LiveEntity) => {
    this.poses.put(entity, this.clock.stamp(), this.clock.interval)
    this.things.set(entity.id, { entity, drawer: null, key: null, isStuck: false })
    this.waiting.add(entity.id)
    // What is on it was somewhere without it.
    for (const child of this.poses.childrenOf(entity.id)) this.waiting.add(child)
  }

  private readonly change = (entity: LiveEntity) => {
    const held = this.held.get(entity.id)
    if (held) {
      held.given = entity.scale
      entity.scale = held.scale
    }
    if (this.poses.put(entity, this.clock.stamp(), this.clock.interval)) this.wake(entity.id)
    this.waiting.add(entity.id)
    this.swinging.add(entity.id)
  }

  private readonly move = (entity: LiveEntity) => {
    if (this.poses.move(entity, this.clock.stamp(), this.clock.interval)) this.wake(entity.id)
  }

  /** What is on it moves as well. */
  private wake(id: number, depth = 0) {
    const thing = this.things.get(id)
    if (thing && thing.drawer !== 'mover' && thing.drawer !== 'person' && thing.drawer !== 'animal') this.woken.add(id)
    if (depth < 6) for (const child of this.poses.childrenOf(id)) this.wake(child, depth + 1)
  }

  private readonly jump = () => {
    this.poses.settle()
    for (const id of this.woken) {
      this.poses.forgive(id)
      this.waiting.add(id)
    }
    this.woken.clear()
    this.swinging.clear()
    this.animals?.settle()
    this.voices.hush()
    this.bullets.clear()
    this.marks.clear()
  }

  private remove(id: number, isGoneForGood: boolean) {
    const thing = this.things.get(id)
    if (!thing) return
    this.things.delete(id)
    this.poses.delete(id)
    for (const child of this.poses.childrenOf(id)) this.waiting.add(child)
    for (const x of [this.waiting, this.swinging, this.woken, this.held]) x.delete(id)
    for (const x of [this.stills, this.movers, this.animals, this.people, this.doors]) x?.drop(id)
    if (thing.key !== null) this.onMap?.leave(thing.key, thing.entity, isGoneForGood)
  }

  private breakDown({ id, look, shown, person }: LiveEntity) {
    const place = this.poses.at(id, this.clock.time)
    const size = Math.min(LARGEST_PUFF, reachOf(shown))
    if (person || look.kind === 'item' || !place || size < 0.2) return
    const { x, y, z } = place.position
    this.marks.add(DUST, { x, y: y + Math.max(0.2, shown.center.y), z }, size)
  }

  private readonly play = ({ look: { path }, kind, position, normal, scale }: LiveEffect) => {
    const { camera, field } = this.scene
    if (kind === PROJECTILE) {
      this.bullets.add(position, normal, field?.heightAt(position.x, position.z) ?? -Infinity)
      return this.marks.add(SHOT, position)
    }
    const look = markOf(path)
    if (look) this.marks.add(look, position, Math.min(4, Math.max(0.25, scale || 1)))
    // A video has no sound, and its time doesn't go as fast as that of whoever makes it.
    if (this.passed === null) void this.noises?.effect(path, position, camera)
  }

  /** Gives something to whoever has to draw it now. The one before goes on until that shows. */
  private arrange(thing: Thing, isNews = false) {
    const { entity } = thing
    const { id } = entity
    // It comes back once that is known. Else it would show as it isn't for a moment.
    if (this.states && !entity.person && !this.states.isKnown(entity)) return
    if (thing.key === null && !entity.person) thing.key = this.onMap?.find(entity) ?? null
    const isOpen = !thing.isStuck && !!this.doors && (entity.flags & ENTITY_FLAGS.open) !== 0 && isDoorPath(entity.shown.path.toLowerCase())
    const isShutting = !isOpen && !!this.doors?.shut(entity)
    const before = thing.drawer
    const next = (thing.drawer = entity.person ? 'person' : this.animals?.put(entity) ? 'animal' : isOpen || isShutting ? 'door' : !this.rests(entity) ? 'mover' : thing.key !== null && this.onMap!.isThere(thing.key, entity) && this.states!.isPlain(entity) && !this.skins.isReady(entity.skin) ? 'map' : 'still')
    if (entity.person) return this.people.put(entity)
    if (next === 'door') {
      if (isOpen) this.doors!.open(entity, isNews && before !== null)
    } else if (next === 'animal') this.animals!.show(id)
    else if (next === 'mover') this.movers.put(entity)
    else if (next === 'still') this.putStill(thing)
    else this.onMap!.show(thing.key!, () => this.shown(id, 'map'))
  }

  private putStill({ entity, key }: Thing) {
    const place = this.poses.restOf(entity.id)
    if (!place) return
    position.copy(place.position)
    rotation.copy(place.rotation)
    lieDown(entity.shown, position, rotation)
    const isElsewhere = this.movers.has(entity.id) || !!this.animals?.shows(entity.id) || !!this.doors?.has(entity.id) || (key !== null && !this.onMap!.isHidden(key))
    this.stills.put(entity, matrixOf({ position, rotation }, entity.scale), isElsewhere)
  }

  private rests({ id, look: { kind } }: LiveEntity) {
    // Rockets and grenades hardly ever lie still.
    if (kind === 'danger') return false
    return this.clock.time - this.poses.movedAt(id) > (REST_OF[kind] ?? REST)
  }

  /** Whoever else had it lets go. */
  private shown(id: number, by: Drawer) {
    const thing = this.things.get(id)
    if (!thing || thing.drawer !== by) return
    if (by !== 'still') this.stills.drop(id)
    if (by !== 'mover') this.movers.drop(id)
    if (by !== 'animal') this.animals?.hide(id)
    if (by !== 'door') this.doors?.drop(id)
    if (by !== 'map' && thing.key !== null) this.onMap?.hide(thing.key)
  }

  update(elapsed: number) {
    const { scene, clock } = this
    const seconds = this.passed ?? elapsed
    if (this.passed !== null) this.passed = 0
    const { camera, field } = scene
    const time = clock.step(seconds)
    const now = performance.now()
    this.letGoOfHeld(now)
    for (const id of this.woken) this.waiting.add(id)
    this.woken.clear()
    if (now - this.settled > SETTLE_EVERY) {
      this.settled = now
      for (const id of this.movers.ids()) {
        const thing = this.things.get(id)
        if (thing?.drawer === 'mover' && this.rests(thing.entity)) this.waiting.add(id)
      }
    }
    for (const id of this.waiting) {
      this.waiting.delete(id)
      const thing = this.things.get(id)
      if (thing) this.arrange(thing, this.swinging.delete(id))
      if (performance.now() - now > PLACE_TIME) break
    }
    this.people.update(seconds, time, clock.interval)
    this.animals?.update(seconds, time, clock.interval)
    this.movers.update(time, camera)
    this.doors?.update(seconds, time)
    this.stills.update()
    this.missing?.update(now)
    this.onMap?.update()
    for (const x of this.boxes) x.update()
    if (now - this.flamed > FLAME_EVERY) this.burn(now)
    this.bullets.update(seconds, camera, (x, z) => field?.heightAt(x, z) ?? -Infinity)
    this.marks.update(seconds)
    this.noises?.update(camera)
    this.voices.update(camera)
    if (!scene.walking || this.solid.version === this.stills.version || now - this.solid.at < SOLID_EVERY) return
    this.solid = { version: this.stills.version, at: now }
    scene.refreshCollision()
  }

  private burn(now: number) {
    this.flamed = now
    const { position: eye } = this.scene.camera
    let left = MOST_FIRES
    for (const { at: { x, y, z }, path } of this.movers.burning.values()) {
      // It has a fire of its own.
      if (this.effects?.emits(path)) continue
      if (Math.hypot(x - eye.x, y - eye.y, -z - eye.z) > FIRE_RANGE) continue
      if (!left--) break
      this.marks.add(FLAME, { x: x + (Math.random() - 0.5) * 0.5, y: y + Math.random() * 0.5, z: z + (Math.random() - 0.5) * 0.5 }, 0.5 + Math.random() * 0.6)
    }
  }

  dispose() {
    this.stopListening()
    this.skins.onFound = () => {}
    this.scene.isExtraMoving = () => false
    this.scene.movingThings = () => []
    this.letGo()
    this.voices.dispose()
    this.people.dispose()
    for (const x of [...this.boxes, this.bullets, this.marks]) x.dispose()
  }
}
