import * as THREE from 'three'
import type { LivePlace } from '../../../server/live'
import type { LiveEntity } from './live-feed'
import { type Gaze, isElsewhere, type Place, Track } from './track'

interface Node {
  /** In the world, and on its parent if it has one. */
  world: Track
  local: Track | null
  parent: number
  /** When it last moved by itself. */
  moved: number
  /** Where somebody has it who moves it in this page, whatever the server says. People turn by the yaw. */
  held: { place: Place; yaw: number | null; /** How often the server said something new since it was let go of. */ news: number } | null
  now: Place
  /** The moment `now` is about. */
  at: number
  isOnWay: boolean
}

const newPlace = (): Place => ({ position: new THREE.Vector3(), rotation: new THREE.Quaternion() })
/** What gets lost on the way to the server and back (m). */
const ARRIVED = 0.02
/** What is put down has one new place, and maybe one from just before. With so many it moves by itself. */
const GOES_ON = 3
const NOBODY: ReadonlySet<number> = new Set<number>()

/**
 * Where everything is at any moment. What is on something goes with it, however many are on top of each other: the server only
 * tells where such a thing is on its parent, and nothing when just the parent moves. While the parent isn't known, the last
 * place in the world counts.
 */
export class Poses {
  private readonly nodes = new Map<number, Node>()
  /** Also of parents that aren't known yet. */
  private readonly children = new Map<number, Set<number>>()

  /** All of it is new, or changed. True when it moved. People aren't held by their parents: the server says where they are in the world. */
  put(entity: LiveEntity, time: number, interval: number) {
    const parent = entity.person ? null : entity.parent
    const gaze = entity.person?.pose
    const node = this.nodes.get(entity.id)
    if (!node) {
      const world = new Track()
      world.add(time, entity.place, interval, gaze)
      const added: Node = { world, local: null, parent: parent?.id ?? 0, moved: -Infinity, held: null, now: newPlace(), at: NaN, isOnWay: false }
      if (parent) this.attach(entity.id, added, parent.place, time)
      this.nodes.set(entity.id, added)
      return false
    }
    const isSame = node.parent === (parent?.id ?? 0)
    // What the server last said of its place in the world can be from before its parent went anywhere.
    const before = !isSame && node.local && this.nodes.has(node.parent) ? this.restOf(entity.id) : null
    if (before) node.world.add(time - interval, { position: before.position, rotation: before.rotation.toArray() }, interval)
    const isWorldNew = isElsewhere(node.world.newest!.place, entity.place)
    const isLocalNew = isSame && !!parent && isElsewhere(node.local!.newest!.place, parent.place)
    const hasMoved = isSame && parent && this.nodes.has(parent.id) ? isLocalNew : isWorldNew || isLocalNew
    if (isWorldNew || gaze) node.world.add(time, entity.place, interval, gaze)
    if (isLocalNew) node.local!.add(time, parent!.place, interval)
    if (!isSame) {
      this.detach(entity.id, node)
      node.parent = parent?.id ?? 0
      if (parent) this.attach(entity.id, node, parent.place, time)
    }
    if (hasMoved) node.moved = time
    if (hasMoved && node.held) node.held.news++
    node.at = NaN
    return hasMoved
  }

  /** Only its place in the world is another. False when that is only what gets lost on the way: the server tells of some things again that stand still. */
  move(entity: LiveEntity, time: number, interval: number) {
    const node = this.nodes.get(entity.id)
    if (!node || (!entity.person && !isElsewhere(node.world.newest!.place, entity.place))) return false
    node.world.add(time, entity.place, interval, entity.person?.pose)
    if (node.held) node.held.news++
    node.moved = time
    node.at = NaN
    return true
  }

  private attach(id: number, node: Node, place: LivePlace, time: number) {
    node.local = new Track()
    node.local.add(time, place, 0)
    const siblings = this.children.get(node.parent)
    if (siblings) siblings.add(id)
    else this.children.set(node.parent, new Set([id]))
  }

  private detach(id: number, node: Node) {
    node.local = null
    const siblings = this.children.get(node.parent)
    siblings?.delete(id)
    if (siblings && !siblings.size) this.children.delete(node.parent)
  }

  delete(id: number) {
    const node = this.nodes.get(id)
    if (!node) return
    if (node.parent) this.detach(id, node)
    this.nodes.delete(id)
  }

  clear() {
    this.nodes.clear()
    this.children.clear()
  }

  /** Everything is at once where it was last heard to be, instead of on its way there. */
  settle() {
    for (const node of this.nodes.values()) {
      node.world.settle()
      node.local?.settle()
      node.at = NaN
    }
  }

  /** It didn't move after all. */
  forgive(id: number) {
    const node = this.nodes.get(id)
    if (node) node.moved = -Infinity
  }

  /** From now on it is there, until it's let go of. */
  hold(id: number, { position, rotation }: Place, yaw: number | null, time: number) {
    const node = this.nodes.get(id)
    if (!node) return
    node.held ??= { place: newPlace(), yaw, news: 0 }
    node.held.place.position.copy(position)
    node.held.place.rotation.copy(rotation)
    node.held.yaw = yaw
    node.moved = time
    node.at = NaN
  }

  /** Call when it's put down. */
  countNews(id: number) {
    const held = this.nodes.get(id)?.held
    if (held) held.news = 0
  }

  /** Whether the server has it where it is held, or it went on from there by itself, like what falls. */
  hasArrived(id: number) {
    const node = this.nodes.get(id)
    if (!node?.held) return true
    const { held } = node
    if (held.news >= GOES_ON) return true
    node.held = null
    node.at = NaN
    const { position, rotation } = this.restOf(id)!
    const isThere = position.distanceTo(held.place.position) < ARRIVED && (held.yaw !== null || Math.abs(rotation.dot(held.place.rotation)) > 0.9999)
    node.held = held
    node.at = NaN
    return isThere
  }

  /** The server says where it is again. */
  letGo(id: number, time: number) {
    const node = this.nodes.get(id)
    if (!node?.held) return
    node.held = null
    node.world.settle()
    node.local?.settle()
    node.moved = time
    node.at = NaN
  }

  childrenOf(id: number) {
    return this.children.get(id) ?? NOBODY
  }

  gazeOf(id: number, time: number): Gaze | null {
    const node = this.nodes.get(id)
    if (!node) return null
    const gaze = node.world.gazeAt(time)
    return node.held && node.held.yaw !== null ? { ...gaze, yaw: node.held.yaw } : gaze
  }

  /** When it last moved, by itself or with what it's on. -Infinity when it never did. */
  movedAt(id: number): number {
    const node = this.nodes.get(id)
    if (!node || node.isOnWay) return -Infinity
    if (!node.local || !this.nodes.has(node.parent)) return node.moved
    node.isOnWay = true
    const above = this.movedAt(node.parent)
    node.isOnWay = false
    return Math.max(node.moved, above)
  }

  /** Where it is at a moment. Read it before asking for the next one: the object is used again. */
  at(id: number, time: number): Place | null {
    const node = this.nodes.get(id)
    if (!node) return null
    if (node.at === time) return node.now
    if (node.held) {
      node.now.position.copy(node.held.place.position)
      node.now.rotation.copy(node.held.place.rotation)
      return node.now
    }
    let above: Place | null = null
    // The game doesn't let things hold each other in a circle, but what comes in two messages could for a moment.
    if (node.local && !node.isOnWay) {
      node.isOnWay = true
      above = this.at(node.parent, time)
      node.isOnWay = false
    }
    if (above && node.local) {
      node.local.at(time, node.now)
      node.now.position.applyQuaternion(above.rotation).add(above.position)
      node.now.rotation.premultiply(above.rotation)
      // It stays right only as long as nothing changes above it.
      node.at = NaN
    } else {
      node.world.at(time, node.now)
      // What it's on can still come.
      node.at = node.local ? NaN : time
    }
    return node.now
  }

  /** Where it is once it has arrived. */
  restOf(id: number) {
    return this.at(id, Infinity)
  }
}
