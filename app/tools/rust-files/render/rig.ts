import * as THREE from 'three'
import { fitClip, pathsOfRig } from '../animations'
import type { ClipData, ClipTrack } from '../unity/clip'
import type { RigNode } from '../unity/scene-extract'

const from = new THREE.Quaternion()
const to = new THREE.Quaternion()
/** Numbers a mix has for each bone: a position, a rotation and a scale. How many a kind of track has of them, and where. */
const NUMBERS = 10
const PLACES = { position: { at: 0, size: 3, order: 0 }, rotation: { at: 3, size: 4, order: 1 }, scale: { at: 7, size: 3, order: 2 } } as const

/** A clip with the bones it moves. */
export interface FittedClip {
  clip: ClipData
  tracks: { node: number; track: ClipTrack }[]
}

export interface ClipShare {
  fitted: FittedClip
  /** Seconds since it began. */
  time: number
  /** All of them together are 1. */
  weight: number
}

/** The objects of a prefab, for clips to move. */
export class Rig {
  readonly bones: THREE.Bone[]
  private readonly paths: Map<number, number>[]
  private clip: ClipData | null = null
  private tracks: { bone: THREE.Bone; track: ClipTrack }[] = []
  /** How the prefab has every bone, and a mix of clips with how much of each kind they had to say about it. */
  private resting: Float32Array | null = null
  private mixed = new Float32Array(0)
  private told = new Float32Array(0)

  constructor(
    private readonly nodes: RigNode[],
    parent: THREE.Object3D
  ) {
    this.paths = pathsOfRig(nodes)
    this.bones = nodes.map(() => new THREE.Bone())
    nodes.forEach((x, i) => (x.parent < 0 ? parent : this.bones[x.parent]).add(this.bones[i]))
    this.rest()
  }

  /** Back to how the prefab has them. */
  private rest() {
    this.nodes.forEach(({ position, rotation, scale }, i) => {
      const bone = this.bones[i]
      bone.position.fromArray(position)
      bone.quaternion.fromArray(rotation)
      bone.scale.fromArray(scale)
    })
  }

  /** Null puts everything back. `below` is what the animator is on. False when the clip is about other bones. */
  use(clip: ClipData | null, below = ''): boolean {
    this.rest()
    this.clip = clip
    this.tracks = []
    if (!clip) {
      return true
    }
    this.tracks = this.fit(clip, below).tracks.map(({ node, track }) => ({ bone: this.bones[node], track }))
    return this.tracks.length > 0
  }

  /** Which of the bones a clip moves. */
  fit(clip: ClipData, below = ''): FittedClip {
    const { root } = fitClip(this.paths, clip, Math.max(0, this.nodes.findIndex((x) => x.path === below)))
    return {
      clip,
      tracks: clip.tracks.flatMap((track) => {
        const node = this.paths[root]?.get(track.path)
        // The object itself stays where it is, or some things would walk out of the picture.
        return node === undefined || (node === root && track.kind === 'position') ? [] : [{ node, track }]
      }),
    }
  }

  /** Several clips at once. A bone that one of them doesn't move is at rest in that one. */
  mix(shares: ClipShare[]) {
    const { nodes, bones } = this
    const resting = (this.resting ??= Float32Array.from(nodes.flatMap((x) => [...x.position, ...x.rotation, ...x.scale])))
    if (!this.mixed.length) {
      this.mixed = new Float32Array(nodes.length * NUMBERS)
      this.told = new Float32Array(nodes.length * 3)
    }
    const { mixed, told } = this
    mixed.fill(0)
    told.fill(0)
    for (const { fitted: { clip, tracks }, time, weight } of shares) {
      const sample = clip.duration > 0 ? Math.min(Math.max(time / clip.duration, 0), 1) * (clip.samples - 1) : 0
      const first = Math.min(Math.floor(sample), clip.samples - 2)
      const part = sample - first
      for (const { node, track: { kind, values } } of tracks) {
        const { at, size, order } = PLACES[kind]
        const [i, to] = [first * size, node * NUMBERS + at]
        told[node * 3 + order] += weight
        let [a, b] = [weight * (1 - part), weight * part]
        if (size === 4) {
          // The same turn can be told with all signs the other way, and the two would cancel each other out.
          const isAlike = (j: number) => values[j] * resting[to] + values[j + 1] * resting[to + 1] + values[j + 2] * resting[to + 2] + values[j + 3] * resting[to + 3] >= 0
          if (!isAlike(i)) a = -a
          if (!isAlike(i + size)) b = -b
        }
        for (let j = 0; j < size; j++) mixed[to + j] += values[i + j] * a + values[i + size + j] * b
      }
    }
    for (let node = 0; node < bones.length; node++) {
      for (const { at, size, order } of [PLACES.position, PLACES.rotation, PLACES.scale]) {
        const rest = 1 - told[node * 3 + order]
        if (rest > 0) for (let i = node * NUMBERS + at, end = i + size; i < end; i++) mixed[i] += resting[i] * rest
      }
      const [bone, i] = [bones[node], node * NUMBERS]
      bone.position.fromArray(mixed, i)
      bone.quaternion.fromArray(mixed, i + 3).normalize()
      bone.scale.fromArray(mixed, i + 7)
    }
  }

  pose(time: number) {
    if (!this.clip) {
      return
    }
    const { duration, samples } = this.clip
    const at = duration > 0 ? Math.min(Math.max(time / duration, 0), 1) * (samples - 1) : 0
    const first = Math.min(Math.floor(at), samples - 2)
    const part = at - first
    for (const { bone, track } of this.tracks) {
      const { kind, values } = track
      if (kind === 'rotation') {
        from.fromArray(values, first * 4)
        to.fromArray(values, first * 4 + 4)
        bone.quaternion.copy(from).slerp(to, part).normalize()
      } else {
        const i = first * 3
        bone[kind].set(values[i] + (values[i + 3] - values[i]) * part, values[i + 1] + (values[i + 4] - values[i + 1]) * part, values[i + 2] + (values[i + 5] - values[i + 2]) * part)
      }
    }
  }
}
