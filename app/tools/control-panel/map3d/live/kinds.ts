import * as THREE from 'three'
import type { LiveKind, LiveLook } from '../../../server/live'

/** For what is drawn as a plain box. */
const COLORS: Record<LiveKind, string> = {
  hidden: '#8f8a83',
  other: '#8f8a83',
  player: '#d9d3ca',
  npc: '#c96f4a',
  animal: '#b98a56',
  vehicle: '#4f8fc0',
  building: '#a2865f',
  deployed: '#8a9a6b',
  loot: '#d3ab4c',
  item: '#e6dcc4',
  corpse: '#7d5550',
  resource: '#93a0a8',
  danger: '#e5492e',
}
/** The same for the page. */
export const pageColorOf = (kind: LiveKind) => COLORS[kind]

const colors = new Map<LiveKind, THREE.Color>()

export function colorOf(kind: LiveKind) {
  let color = colors.get(kind)
  if (!color) colors.set(kind, (color = new THREE.Color(COLORS[kind])))
  return color
}

/** With Rust's files open, what has no model and is nothing special can't be seen in the game either. That goes for the seats and hatches of a vehicle too. */
export const isUnseen = ({ look, parent }: { look: LiveLook; parent: unknown }) => look.kind === 'other' || !!parent

/** Boxes smaller than this aren't worth drawing, and those larger than that aren't about how large something looks (m). */
const SMALLEST = 0.2
const LARGEST = 150
/** Nothing is thinner than this, or it would flicker from afar. */
const THIN = 0.04

const size = new THREE.Vector3()
const center = new THREE.Vector3()

/** Takes a box of 1 m to the one around something that is at `matrix`. False when there is none worth drawing. */
export function boxAt(look: LiveLook, matrix: THREE.Matrix4, out: THREE.Matrix4) {
  const { x, y, z } = look.size
  const largest = Math.max(x, y, z)
  if (!(largest >= SMALLEST && largest <= LARGEST)) return false
  center.set(look.center.x, look.center.y, look.center.z).applyMatrix4(matrix)
  out.copy(matrix).scale(size.set(Math.max(x, THIN), Math.max(y, THIN), Math.max(z, THIN))).setPosition(center)
  return true
}

/** How far anything of it is from where it is (m), as far as its box says. */
export const reachOf = ({ center: c, size: s }: LiveLook) => Math.hypot(Math.abs(c.x) + s.x / 2, Math.abs(c.y) + s.y / 2, Math.abs(c.z) + s.z / 2)

const UP = new THREE.Vector3(0, 1, 0)
const forward = new THREE.Vector3()
const lying = new THREE.Quaternion()
const ON_BACK = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const ON_SIDE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
const ANIMAL = /\/(agents|animals)\//
/** Hips above the feet: a body is where those are. */
const HIPS = 0.9
/** Half of how thick a body is that lies on its back, and an animal's on its side (m). */
const HALF_BODY = 0.14
const HALF_ANIMAL = 0.25

const NAMED_CORPSE = /corpse[^/]*$/

/** The dead have no bones that say how they fell, and would stand there as if nothing had happened. So they are laid down where they are. */
export function lieDown({ kind, path }: LiveLook, position: THREE.Vector3, rotation: THREE.Quaternion) {
  if (kind !== 'corpse' || !NAMED_CORPSE.test(path)) return
  forward.set(0, 0, 1).applyQuaternion(rotation)
  // One that already points up or down has no way it faces.
  const yaw = Math.hypot(forward.x, forward.z) < 0.1 ? 0 : Math.atan2(forward.x, forward.z)
  const isAnimal = ANIMAL.test(path)
  rotation.setFromAxisAngle(UP, yaw).multiply(lying.copy(isAnimal ? ON_SIDE : ON_BACK))
  position.y += isAnimal ? HALF_ANIMAL : HALF_BODY
  if (!isAnimal) position.add(forward.set(Math.sin(yaw) * HIPS, 0, Math.cos(yaw) * HIPS))
}
