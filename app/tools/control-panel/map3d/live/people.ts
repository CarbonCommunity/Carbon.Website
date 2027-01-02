import * as THREE from 'three'
import './live.css'
import { POSE } from '../../../server/live'
import type { AssetClient } from '../../../rust-files/client'
import { SEATED } from '../../../rust-files/mounts'
import type { MapScene } from '../render/map-scene'
import type { OtherPlayer, OtherPlayers, PlayerPlace } from '../render/other-players'
import type { Rest } from '../render/player-motion'
import type { PropLoader } from '../render/prop-loader'
import type { LiveEntity } from './live-feed'
import type { Poses } from './poses'
import { ANYHOW, lookFrom, Seats, sit, type Sitting } from './seats'

/** So many have a body made of the game's own parts, those closest to the camera. */
const MOST_BODIES = 32
/** Easy to tell apart, and none is what the land looks like. */
const COLORS = ['#f0a63c', '#5fb4e8', '#e8705f', '#7ecb74', '#c58be0', '#e6d35a', '#58cbbd', '#ea8fb8']
const NPC_COLOR = '#c96f4a'
const DEGREES = Math.PI / 180
/** How fast someone goes is taken from where they were this long ago (ms). */
const PACE_OVER = 100
/** Faster than this nobody goes by themselves (m/s). */
const FASTEST = 60
/** With this much water above the feet, and nothing under them, someone swims (m). */
const AFLOAT = 1.1
/** Someone this far above the land stands on something else (m). On a slope the game has them a bit higher, as what they stand with is this wide. */
const OFF_LAND = 0.06
const WIDTH = 0.5
const EYES = 1.5
const EYES_DUCKED = 0.9
/** What moves farther away than this isn't looked at closely (m). */
const NEAR = 220
/** Someone with a parachute on their back dives after this long in the air (s), and at this speed (m/s). */
const DIVES_AFTER = 1
const DIVES_AT = 10
/** The dead are where their hips are, which is this high above what they lie on (m). */
const HIPS = 0.13
const ASLEEP: Rest = { clips: [['sleep', 1]] }
/** How they fell isn't known. */
const DEAD: Rest = { clips: [['sleep', 1]], isLifeless: true }
const WOUNDED: Rest = { clips: [['wounded', 1]] }
const DIVING: Rest = { clips: [['3p_freefall', 1]] }
const SITTING: Rest = { clips: [[SEATED[ANYHOW], 1]] }

interface Person {
  entity: LiveEntity
  /** Seconds off the ground. */
  airTime: number
  drawn: number | null
  isStill: boolean
}

const now = new THREE.Vector3()
const before = new THREE.Vector3()
const turn = new THREE.Quaternion()
const ahead = new THREE.Vector3()

/** Players and NPCs, with the bodies that others who look at a map have. */
export class LivePeople {
  private readonly all = new Map<number, Person>()
  private readonly bodies: OtherPlayers
  private readonly seats = new Seats(() => (this.isDirty = true))
  private isDirty = false
  /** Someone close enough to be looked at moved in the last frame. */
  isMoving = false

  constructor(
    private readonly scene: MapScene,
    private readonly poses: Poses,
    private readonly entityOf: (id: number) => LiveEntity | undefined,
    isTalking: (id: number) => boolean
  ) {
    this.bodies = scene.createOthers({ isSmooth: true, mostBodies: MOST_BODIES, isTalking })
  }

  /** Where someone is heard from, which is where they are drawn. */
  mouthOf(id: number) {
    const place = this.bodies.placeOf(id)
    return place && { x: place.x, y: place.y + place.eyes, z: place.z }
  }

  setFiles(client: AssetClient | null, loader: PropLoader | null) {
    this.seats.setFiles(client)
    if (client && loader) this.bodies.setFiles(client, loader)
    else this.bodies.clear()
  }

  put(entity: LiveEntity) {
    const known = this.all.get(entity.id)
    if (known) {
      known.entity = entity
      known.drawn = null
    } else this.all.set(entity.id, { entity, airTime: 0, drawn: null, isStill: false })
    this.isDirty = true
  }

  has(id: number) {
    return this.all.has(id)
  }

  /** Whether bodies and clothes are still to come. */
  get isDressing() {
    return this.bodies.isDressing
  }

  /** Whether their names are over them. */
  showNames(isOn: boolean) {
    this.bodies.isNamed = isOn
  }

  drop(id: number) {
    if (this.all.delete(id)) this.isDirty = true
  }

  clear() {
    this.all.clear()
    this.isDirty = true
  }

  update(seconds: number, time: number, interval: number) {
    const { camera } = this.scene
    if (this.isDirty) {
      this.isDirty = false
      this.bodies.set([...this.all.values()].map(({ entity }) => cardOf(entity, this.seatOf(entity)?.canHold ?? true)))
      // Those who are new have nowhere to be yet.
      for (const x of this.all.values()) x.drawn = null
    }
    this.isMoving = false
    for (const [id, person] of this.all) {
      // Until it's over, and one time more for the pace to end.
      const movedAt = Math.max(this.poses.movedAt(id), person.entity.parent ? this.poses.movedAt(person.entity.parent.id) : -Infinity)
      if (person.drawn !== null && person.isStill && person.drawn >= movedAt) continue
      const place = this.placeOf(person, seconds, time, interval)
      if (!place) continue
      person.drawn = time
      person.isStill = !place.vx && !place.vy && !place.vz && time > movedAt
      this.bodies.move(id, place)
      if (!person.isStill && Math.hypot(place.x - camera.position.x, place.y - camera.position.y, -place.z - camera.position.z) < NEAR) this.isMoving = true
    }
    this.bodies.update(seconds, camera, this.scene.player.groundAt)
  }

  private seatOf(entity: LiveEntity) {
    const { person, parent } = entity
    return this.seats.of(entity, parent ? this.entityOf(parent.id) : undefined, (person!.pose.state & POSE.mounted) !== 0)
  }

  /** Where their seat has them. */
  private sittingOf(entity: LiveEntity, time: number, over: number): Sitting | null {
    const mount = this.seatOf(entity)
    const { parent } = entity
    if (!mount || !parent) return null
    const then = this.poses.at(parent.id, time - over)
    if (!then) return null
    before.copy(then.position)
    const on = this.poses.at(parent.id, time)!
    return sit(mount, on, parent.place, on.position.distanceTo(before) / (over / 1000))
  }

  private placeOf(x: Person, seconds: number, time: number, interval: number): PlayerPlace | null {
    const { entity } = x
    const { person, parent, isDead, isWounded } = entity
    const gaze = this.poses.gazeOf(entity.id, time)
    const at = this.poses.at(entity.id, time)
    if (!at || !gaze || !person) return null
    now.copy(at.position)
    const over = Math.max(PACE_OVER, interval)
    // The game counts it the other way.
    const [yaw, pitch] = [gaze.yaw * DEGREES, -gaze.pitch * DEGREES]
    const sitting = this.sittingOf(entity, time, over)
    if (sitting) {
      x.airTime = 0
      const { position, rotation, rests } = sitting
      return { ...STILL, x: position.x, y: position.y, z: position.z, ...lookFrom(rotation, yaw, pitch), seat: rotation, rests, isAiming: (person.pose.state & POSE.aiming) !== 0 }
    }
    before.copy(this.poses.at(entity.id, time - over)!.position)
    // On a boat nobody runs just because it goes: what counts is how they move on it.
    if (parent) this.carry(parent.id, before, time - over, time)
    const pace = (axis: 'x' | 'y' | 'z') => (now[axis] - before[axis]) / (over / 1000)
    const is = (flag: number) => (person.pose.state & flag) !== 0
    const isSleeping = is(POSE.sleeping)
    const isHeld = is(POSE.mounted)
    const isStopped = isHeld || Math.hypot(now.x - before.x, now.y - before.y, now.z - before.z) < 0.01 || Math.hypot(pace('x'), pace('y'), pace('z')) > FASTEST
    const [vx, vy, vz] = isStopped ? [0, 0, 0] : [pace('x'), pace('y'), pace('z')]
    const isOnLadder = is(POSE.onLadder)
    const isOff = !is(POSE.onGround) && !isOnLadder && !isHeld && !is(POSE.flying)
    const isSwimming = isOff && (this.scene.field?.waterLevelAt(now.x, now.z) ?? -Infinity) - now.y > AFLOAT
    x.airTime = isOff && !isSwimming ? x.airTime + seconds : 0
    const isDucking = is(POSE.ducked)
    if (isDead) now.y -= HIPS
    const isCrawling = isWounded && is(POSE.crawling)
    const isDiving = is(POSE.parachute) && x.airTime > DIVES_AFTER && vy < -DIVES_AT
    const rests = isDead ? DEAD : isSleeping ? ASLEEP : isCrawling ? undefined : isWounded ? WOUNDED : isHeld ? SITTING : isDiving ? DIVING : undefined
    return {
      x: now.x,
      y: now.y,
      z: now.z,
      eyes: isDucking ? EYES_DUCKED : EYES,
      bump: 0,
      yaw: yaw + this.yawOfFloor(entity, time),
      pitch,
      vx,
      vy,
      vz,
      isDucking,
      isJumping: is(POSE.jumped) && isOff && !isSwimming,
      airTime: x.airTime,
      isOnLadder,
      isSwimming,
      isAiming: is(POSE.aiming),
      isRelaxed: is(POSE.relaxed),
      isAboveLand: this.isAboveLand(now),
      // Their feet don't look for the ground then.
      isFlying: is(POSE.flying) || isHeld || !!parent,
      isCrawling,
      rests,
      lies: isSleeping || isDead || isWounded,
    }
  }

  /** On a boat, where a player looks counts from the way it goes. NPCs look somewhere in the world. */
  private yawOfFloor({ person, parent, isDead }: LiveEntity, time: number) {
    if (!parent || !person!.steamId || isDead || person!.pose.state & POSE.mounted) return 0
    const floor = this.poses.at(parent.id, time)
    if (!floor) return 0
    ahead.set(0, 0, 1).applyQuaternion(floor.rotation)
    return Math.atan2(ahead.x, ahead.z)
  }

  /** What they stand on is only known around someone who walks, but the server says how high they are. */
  private isAboveLand({ x, y, z }: THREE.Vector3) {
    const { field } = this.scene
    if (!field) return false
    const height = field.heightAt(x, z)
    if (y - height < OFF_LAND) return false
    const slope = Math.hypot(field.heightAt(x + 0.5, z) - field.heightAt(x - 0.5, z), field.heightAt(x, z + 0.5) - field.heightAt(x, z - 0.5))
    return y - height > OFF_LAND + WIDTH * (Math.hypot(1, slope) - 1)
  }

  /** Where a place would be now that went along with something since then. */
  private carry(id: number, place: THREE.Vector3, from: number, to: number) {
    const then = this.poses.at(id, from)
    if (!then) return
    place.sub(then.position).applyQuaternion(turn.copy(then.rotation).invert())
    const { position, rotation } = this.poses.at(id, to)!
    place.applyQuaternion(rotation).add(position)
  }

  dispose() {
    this.all.clear()
    this.bodies.dispose()
  }
}

/** What is the same for everyone in a seat. */
const STILL = { eyes: EYES_DUCKED, bump: 0, vx: 0, vy: 0, vz: 0, isDucking: false, isJumping: false, airTime: 0, isOnLadder: false, isSwimming: false, isRelaxed: false, isFlying: true }

/** The same color every time someone is there. */
function colorFor(id: string) {
  let sum = 0
  for (const x of id) sum = (sum * 31 + x.charCodeAt(0)) >>> 0
  return COLORS[sum % COLORS.length]
}

function cardOf({ id, person, isDead, isWounded }: LiveEntity, canHold: boolean): OtherPlayer {
  const { name, steamId, worn, held: inHands, pose } = person!
  const isAsleep = (pose.state & POSE.sleeping) !== 0
  const state = isDead ? 'dead' : isWounded ? 'wounded' : isAsleep ? 'asleep' : ''
  const held = state || !canHold ? '' : inHands
  if (!steamId) return { id, name, color: NPC_COLOR, worn, held, state: isDead ? state : '', isQuiet: true }
  return { id, name, color: colorFor(steamId), steamId, worn, held, state, isQuiet: isDead || isAsleep }
}
