import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import { type HeldItem, HeldItems } from './held-items'
import type { MovingShadows } from './moving-shadows'
import { type Body, build, MIDDLE, NOBODY, pose, REACH } from './player'
import { type Movement, PlayerMotion } from './player-motion'
import type { PropLoader } from './prop-loader'

export interface OtherPlayer {
  id: number
  name: string
  color: string
  /** The game picks face, skin and hair by it. */
  steamId?: string
  /** Short names of what they wear. */
  worn: string[]
  /** Short name of what they have in their hands. */
  held?: string
  /** What else there is to say about them, after the name. */
  state?: string
  /** The name only shows close by, and doesn't stand out. */
  isQuiet?: boolean
}

/** Where someone is: on foot, or in the air where their camera is. */
export interface PlayerPlace extends Movement {
  isFlying: boolean
  /** Asleep, hurt or dead: along the ground, whichever way that goes. */
  lies?: boolean
  /** Which way their seat faces, and is tilted. Their own yaw and pitch count from there. */
  seat?: THREE.Quaternion
  /** They stand on something above the land, such as a floor. Without it the land right below counts as well. */
  isAboveLand?: boolean
}

export interface CrowdSettings {
  /** Their places are smooth already, and come with every frame. */
  isSmooth?: boolean
  /** So many have a body, those closest by. The others are plain. */
  mostBodies?: number
  /** Whether someone says something right now, which shows next to their name. */
  isTalking?: (id: number) => boolean
}

/** Someone this close would only be in the way: whoever joins looks from the same spot at first (m). */
const TOO_CLOSE = 1.2
/** Farther than this the body stands still, and farther than that it isn't drawn (m). Names always show. */
const LIVELY = 80
const SEEN = 1500
/** They come a few times a second. How fast the body gets to the newest one, and from how far away it doesn't walk there (m). */
const CATCH_UP = 10
const JUMP = 300
/** Of those who come every frame nobody is this much farther in the next one, unless they were put there (m). */
const LEAP = 8
/** Someone who isn't heard of for this long while moving has their page in the background, and stands still (ms). */
const SILENT = 1000
/** Names tell how far away someone is from here on (m). */
const FAR = 100
/** Quiet names show up to here (m). */
const QUIET = 60
/** Who has a body is looked at this often (ms), and nobody loses it before this many others are closer. */
const CHOOSE_EVERY = 500
const SPARE_BODIES = 6
/** Hips above the feet, and how much higher or lower than them the ground below someone who lies may be (m). */
const HIPS = 0.9
const UNEVEN = 0.7
/** Everything of someone who holds something long is within this far (m). */
const REACH_HOLDING = 3
/** The highest thing a foot could stand on there, for someone standing at y. `isAboveLand`: other than the land itself. */
export type FindGround = (x: number, y: number, z: number, isAboveLand?: boolean) => number | null
const nowhere = () => null

/** The name is this high above the feet (m), or above the head of someone who doesn't stand. */
const ABOVE = 2.15
const ABOVE_HEAD = 0.45

interface Someone {
  player: OtherPlayer
  group: THREE.Group
  /** Stands in until there is a body, and for those without the game's files. */
  plain: THREE.Group
  tag: HTMLElement
  far: HTMLElement
  now: PlayerPlace | null
  body: Body | null
  motion: PlayerMotion | null
  item: HeldItem | null
  /** Short name of what was last put into their hands, or is about to be. */
  held: string
  given: number
  worn: string
  asked: number
  away: number
  /** What the body was last seen doing instead of being on foot. */
  rests: string
}

/** The others who are on the same map, each with a body and a name over it. */
export class OtherPlayers {
  private readonly all = new Map<number, Someone>()
  /** The newest of each, also of those who aren't known by name yet. */
  private readonly places = new Map<number, PlayerPlace>()
  private readonly heard = new Map<number, number>()
  private client: AssetClient | null = null
  private loader: PropLoader | null = null
  private readonly shape = new THREE.CapsuleGeometry(0.25, 1, 4, 12).translate(0, 0.76, 0)
  private readonly head = new THREE.SphereGeometry(0.17, 16, 12).translate(0, 1.62, 0)
  /** Shows which way they look. */
  private readonly eyes = new THREE.BoxGeometry(0.24, 0.07, 0.1).translate(0, 1.65, 0.13)
  private readonly dark = new THREE.MeshStandardMaterial({ color: '#15160f', roughness: 0.4 })
  private readonly at = new THREE.Vector3()
  private readonly turn = new THREE.Quaternion()
  private movedAt = 0

  constructor(
    private readonly root: THREE.Object3D,
    private readonly container: () => HTMLElement,
    private readonly shadows: () => MovingShadows,
    private readonly settings: CrowdSettings = {}
  ) {}

  /** Nobody is in the pictures that are made of the map. */
  isHidden = false
  /** Whether their names are over them. */
  isNamed = true

  /** Someone moved a moment ago. */
  get isMoving() {
    return performance.now() - this.movedAt < 500
  }

  /** Everyone there is now. */
  set(players: OtherPlayer[]) {
    const ids = new Set(players.map((x) => x.id))
    for (const [id, x] of this.all) if (!ids.has(id)) this.drop(id, x)
    for (const id of this.places.keys()) {
      if (ids.has(id)) continue
      this.places.delete(id)
      this.heard.delete(id)
    }
    for (const player of players) {
      const known = this.all.get(player.id) ?? this.add(player)
      known.player = player
      known.tag.firstChild!.textContent = player.name
      known.tag.classList.toggle('quiet', !!player.isQuiet)
      // Else whoever is close enough gets one soon.
      if (!this.settings.mostBodies || known.worn) void this.load(known)
      void this.give(known)
    }
  }

  move(id: number, place: PlayerPlace) {
    this.places.set(id, place)
    this.movedAt = performance.now()
    this.heard.set(id, this.movedAt)
  }

  placeOf(id: number) {
    return this.places.get(id) ?? null
  }

  private add(player: OtherPlayer) {
    const group = new THREE.Group()
    group.name = 'Other player'
    group.visible = false
    // So they tip over the way they face.
    group.rotation.order = 'YXZ'
    const plain = new THREE.Group()
    const material = new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.8 })
    plain.add(new THREE.Mesh(this.shape, material), new THREE.Mesh(this.head, material), new THREE.Mesh(this.eyes, this.dark))
    group.add(plain)
    this.root.add(group)
    const tag = document.createElement('div')
    tag.className = 'map-other-player'
    tag.style.setProperty('--who', player.color)
    tag.hidden = true
    const far = document.createElement('small')
    tag.append(document.createElement('span'), far)
    this.container().append(tag)
    const someone: Someone = { player, group, plain, tag, far, now: null, body: null, motion: null, item: null, held: '', given: 0, worn: '', asked: 0, away: Infinity, rests: '' }
    this.all.set(player.id, someone)
    return someone
  }

  private drop(id: number, x: Someone) {
    this.letGo(x)
    x.group.removeFromParent()
    ;((x.plain.children[0] as THREE.Mesh).material as THREE.Material).dispose()
    x.tag.remove()
    this.all.delete(id)
  }

  // ---------- Bodies ----------

  /** The game's files were opened, for a new map. */
  setFiles(client: AssetClient, loader: PropLoader) {
    this.clear()
    this.client = client
    this.loader = loader
    this.items = new HeldItems(client, loader)
    this.chosen = 0
    if (!this.settings.mostBodies) for (const x of this.all.values()) void this.load(x)
  }

  private items: HeldItems | null = null
  private chosen = 0
  isDressing = false
  /** The same for everybody. */
  private moves: ReturnType<AssetClient['moves']> | null = null

  /** Those closest by get a body. */
  private choose(most: number) {
    const now = performance.now()
    if (!this.loader || now - this.chosen < CHOOSE_EVERY) return
    this.chosen = now
    const near = [...this.all].sort(([, a], [, b]) => a.away - b.away)
    for (const [, x] of near.slice(most + SPARE_BODIES)) if (x.worn) this.letGo(x)
    void this.dress(near.slice(0, most).filter(([, x]) => x.away < SEEN))
  }

  /** One after the other: what someone wears is all over the game's files, and dozens at once would keep everything else from being read. */
  private async dress(people: [number, Someone][]) {
    if (this.isDressing) return
    this.isDressing = true
    for (const [id, x] of people) if (this.all.get(id) === x) await this.load(x)
    this.isDressing = false
  }

  /** Lets go of everything that came from the game's files. */
  clear() {
    this.client = this.loader = this.moves = this.items = null
    for (const x of this.all.values()) this.letGo(x)
  }

  private letGo(x: Someone) {
    x.asked++
    x.worn = ''
    this.takeAway(x)
    if (x.body) {
      this.shadows().remove(x.body.whole)
      x.body.release()
    }
    x.body = x.motion = null
    x.plain.visible = true
  }

  private async load(x: Someone) {
    const { client, loader } = this
    const { steamId = NOBODY, worn: clothing } = x.player
    const worn = [steamId, ...clothing].join()
    if (!client || !loader || x.worn === worn) return
    x.worn = worn
    const current = ++x.asked
    const isStale = () => current !== x.asked || loader !== this.loader
    try {
      const [data, clips] = await Promise.all([client.figure({ steamId, clothing }), (this.moves ??= client.moves())])
      if (isStale()) return
      const body = await build(data, loader)
      if (isStale()) return body.release()
      this.takeAway(x)
      if (x.body) {
        this.shadows().remove(x.body.whole)
        x.body.release()
      }
      body.own.visible = false
      x.body = body
      x.motion = new PlayerMotion(data.bones, clips)
      if (x.now) x.motion.place(x.now.yaw)
      x.group.add(body.whole)
      x.plain.visible = false
      this.movedAt = performance.now()
      void this.give(x)
    } catch {
      // The plain one stays.
      if (!isStale()) this.moves = null
    }
  }

  /** Puts what they hold into their hands, once they have a body. */
  private async give(x: Someone) {
    const { items } = this
    const { body, motion } = x
    const { held = '' } = x.player
    if (!items || !body || !motion || x.held === held) return
    this.takeAway(x)
    x.held = held
    const current = x.given
    const isStale = () => current !== x.given
    const data = held ? await items.read(held) : null
    if (isStale()) return
    const isFar = x.away > LIVELY
    motion.take(data && { ...data, prop: body.bones.findIndex((bone) => bone.name === data.hand) }, isFar)
    // Farther away they are posed only once.
    if (isFar) body.isPosed = false
    this.movedAt = performance.now()
    if (!data) return
    try {
      const item = await items.make(data)
      const hand = body.bones.find((bone) => bone.name === item.hand)
      if (isStale() || !hand) return item.release()
      x.item = item
      hand.add(item.model)
      this.movedAt = performance.now()
    } catch {
      // Then their hands stay empty.
    }
  }

  private takeAway(x: Someone) {
    x.item?.release()
    x.item = null
    x.held = ''
    x.given++
  }

  // ---------- Every frame ----------

  update(dt: number, camera: THREE.PerspectiveCamera, groundAt: FindGround) {
    if (!this.all.size) return
    if (this.settings.mostBodies) this.choose(this.settings.mostBodies)
    const { clientWidth: width, clientHeight: height } = this.container()
    for (const [id, x] of this.all) {
      let place = this.places.get(id)
      if (!place) continue
      if (!this.settings.isSmooth && performance.now() - this.heard.get(id)! > SILENT) place = { ...place, vx: 0, vy: 0, vz: 0 }
      this.follow(x, place, dt)
      const now = x.now!
      const away = (x.away = Math.hypot(camera.position.x - now.x, camera.position.y - now.y - now.eyes, -camera.position.z - now.z))
      const isDrawn = !this.isHidden && away > TOO_CLOSE && away < SEEN
      x.group.visible = isDrawn
      if (isDrawn) this.pose(x, now, away, dt, now.isFlying ? nowhere : now.isAboveLand ? (x, y, z) => groundAt(x, y, z, true) : groundAt)
      else if (x.body) this.shadows().remove(x.body.whole)
      const { name, state, isQuiet } = x.player
      const hasName = !!name && (!isQuiet || away < QUIET)
      if (hasName) this.at.set(now.x, now.y + this.nameHeight(x, now), -now.z).project(camera)
      const isInFront = hasName && this.isNamed && !this.isHidden && this.at.x > -1 && this.at.x < 1 && this.at.y > -1 && this.at.y < 1 && away > TOO_CLOSE && this.isAhead(camera, now)
      x.tag.hidden = !isInFront
      if (!isInFront) continue
      if (this.settings.isTalking) x.tag.classList.toggle('talks', this.settings.isTalking(id))
      x.tag.style.transform = `translate(${Math.round((this.at.x * 0.5 + 0.5) * width)}px, ${Math.round((0.5 - this.at.y * 0.5) * height)}px) translate(-50%, -100%)`
      const far = away < FAR ? '' : away < 1000 ? `${Math.round(away / 10) * 10} m` : `${(away / 1000).toFixed(1)} km`
      const more = [state, far].filter(Boolean).join(', ')
      if (x.far.textContent !== more) x.far.textContent = more
    }
  }

  private nameHeight({ body, motion }: Someone, { rests, isCrawling, lies }: PlayerPlace) {
    if ((rests || isCrawling) && body?.isPosed) return motion!.headHeight + ABOVE_HEAD
    return lies ? ABOVE_HEAD * 2 : ABOVE
  }

  private readonly ahead = new THREE.Vector3()
  private isAhead(camera: THREE.Camera, { x, y, z }: PlayerPlace) {
    const { position } = camera
    return camera.getWorldDirection(this.ahead).dot({ x: x - position.x, y: y - position.y, z: -z - position.z }) > 0
  }

  private follow(x: Someone, place: PlayerPlace, dt: number) {
    const last = x.now
    if (last && this.settings.isSmooth) {
      if (Math.hypot(last.x - place.x, last.y - place.y, last.z - place.z) > LEAP) x.motion?.place(place.yaw)
      x.now = place
      return
    }
    if (!last || Math.hypot(last.x - place.x, last.y - place.y, last.z - place.z) > JUMP) {
      x.now = { ...place }
      x.motion?.place(place.yaw)
      return
    }
    const part = 1 - Math.exp(-dt * CATCH_UP)
    const turn = place.yaw - last.yaw
    x.now = {
      ...place,
      x: last.x + (place.x - last.x) * part,
      y: last.y + (place.y - last.y) * part,
      z: last.z + (place.z - last.z) * part,
      yaw: last.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * part,
      pitch: last.pitch + (place.pitch - last.pitch) * part,
    }
  }

  private pose(x: Someone, now: PlayerPlace, away: number, dt: number, groundAt: FindGround) {
    const { body, motion, group } = x
    const rests = now.isCrawling ? 'crawl' : (now.rests?.clips[0][0] ?? '')
    if (rests !== x.rests) {
      // Which way they face counts from somewhere else then, and those far away wouldn't get there step by step.
      if (now.seat || group.userData.isSeated || away > LIVELY) motion?.place(now.yaw)
      if (body) body.isPosed = false
      x.rests = rests
      group.userData.isSeated = !!now.seat
    }
    let { yaw } = now
    if (body && motion && (away < LIVELY || !body.isPosed)) {
      motion.update(dt, now, groundAt)
      pose(body.bones, motion.rotations, motion.positions)
      body.isPosed = true
      yaw = motion.yaw
    } else if (now.seat) yaw = 0
    group.position.set(now.x, now.y, now.z)
    if (now.seat) group.quaternion.copy(now.seat).multiply(this.turn.setFromAxisAngle(group.up, yaw))
    else group.rotation.set(0, yaw, 0)
    if (now.lies) this.lay(group, now, groundAt)
    // The plain one has no clips.
    x.plain.rotation.x = now.lies ? Math.PI / 2 : 0
    if (!body) return
    const { x: atX, y, z } = group.position
    this.shadows().move(body.whole, this.at.set(atX, y + MIDDLE, -z), x.item ? REACH_HOLDING : REACH)
  }

  /** Tilts someone along the ground below them. */
  private lay(group: THREE.Group, { x, y, z, yaw }: PlayerPlace, groundAt: FindGround) {
    // To the head.
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
    const ends = [1, -1].map((end) => groundAt(x + sin * end * HIPS, y, z + cos * end * HIPS))
    if (ends.some((height) => height === null || Math.abs(height - y) > UNEVEN)) return
    group.rotation.x = -Math.atan2(ends[0]! - ends[1]!, HIPS * 2)
    group.position.y = (ends[0]! + ends[1]!) / 2
  }

  dispose() {
    this.set([])
    this.clear()
    for (const x of [this.shape, this.head, this.eyes, this.dark]) x.dispose()
  }
}
