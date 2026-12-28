import { clipsOfController, swappedClips } from './animations'
import { type FigureBone, type FigureMaterial, type FigurePart, type FigureReader, type Model, onBones, visibleRenderers } from './figure'
import type { AssetFile } from './asset-source'
import type { AssetLibrary } from './library'
import type { AssetKey } from './unity/asset-database'
import type { ClipData } from './unity/clip'

/** How the arms hold something, by the name the player's animator has for it. An item brings its own clips for these. */
const POSES = {
  idle: '3p_stance-idle',
  run: '3p_stance-idle_relax_running',
  aim: '3p_stance-aim',
  crouch: 'stance-idle',
  crouchAim: 'stance-aim',
  relax: 'stance-idle_relax',
  relaxMove: '3p_stance-idle_relax_moving',
} as const
export type HoldPose = keyof typeof POSES
/** What comes closest to a pose that something doesn't have, like aiming with a bandage. */
const INSTEAD: Partial<Record<HoldPose, HoldPose>> = { run: 'idle', aim: 'idle', crouch: 'idle', crouchAim: 'aim', relax: 'idle', relaxMove: 'relax' }
/** What the clips end with where something has an animator of its own, which moves one arm or both. */
const OWN_POSES = { idle: /_idle$/, aim: /_(ads|aim|aiming|idle_aim|aim_idle)$/ } as const
/** Tracks name bones by index, which are the same for every figure. */
export type HoldClips = Partial<Record<HoldPose, ClipData>>

/** What someone has in their hands. */
export interface HeldData {
  /** The bone it hangs on. */
  hand: string
  bones: FigureBone[]
  parts: FigurePart[]
  clips: HoldClips
  /** How the upper spine is turned next to where they look, so that what they hold points there. */
  spine: [number, number, number, number] | null
  /** Taken more and more from the first of the two speeds on (m/s), and only that at the second one. */
  sprint: { clip: ClipData; speeds: [number, number] } | null
  /** Arms with a tool swing along a little with the steps: how much of that comes back, in full from this speed on (m/s). */
  swing: { part: number; speed: number } | null
}

/** The clips move this bone and those below. The legs go on as without anything in the hands. */
export const HOLD_ROOT = 'spine4'

/** Reads what players hold: the model in their hands, and how they hold it. */
export class HeldReader {
  private readonly clips = new Map<AssetKey, Promise<ClipData | null>>()
  private skeleton: Promise<{ bones: FigureBone[]; moved: Set<number> }> | null = null

  constructor(
    private readonly library: AssetLibrary,
    private readonly figures: FigureReader
  ) {}

  /** By the item's short name. Null for what nobody sees in someone's hands. */
  async read(shortName: string): Promise<HeldData | null> {
    const path = (await this.figures.readItems()).held.get(shortName)
    const model = path && (await this.figures.model(path))
    if (!model) return null
    const { file } = model
    const scripts = await this.scriptsOf(model)
    // Each kind of weapon and tool has a script of its own, with the same fields for this.
    const held = scripts.find((x) => x.handBone !== undefined)
    if (!held) return null
    const parts: FigurePart[] = []
    for (const renderer of visibleRenderers(model, [])) {
      const mesh = await this.figures.keyOf(file, renderer.mesh)
      if (!mesh) continue
      const materials = await Promise.all(
        (renderer.data.m_Materials ?? []).map(async (x: any): Promise<FigureMaterial | null> => {
          const id = await this.figures.keyOf(file, x)
          const data = id && (await this.figures.material(id))
          return id && data ? { id, data } : null
        })
      )
      if (!materials.some((x) => x)) continue
      const pointers: any[] = renderer.isSkinned ? (renderer.data.m_Bones ?? []) : []
      const bones = pointers.length ? pointers.map((x) => model.byTransform.get(x.m_PathID) ?? 0) : [renderer.node]
      parts.push({ name: model.nodes[renderer.node].name, mesh, materials, bones, castsShadow: renderer.data.m_CastShadows !== 0, isUnseen: false })
    }
    const { UseCustomSpineOffset: isTurned, CustomSpineOffset: turn } = held.holdInfo ?? {}
    const animator = scripts.find((x) => x.ChildController)
    const own = await swappedClips(this.library.db, file, held.HoldAnimationOverride, (key) => this.library.clipName(key))
    return {
      hand: held.handBone,
      bones: model.nodes.map(({ name, parent, bone }) => ({ name, parent, ...bone })),
      parts,
      clips: own.size || !animator ? await this.clipsOf(own) : await this.clipsOf(await this.ownPoses(file, animator), await this.maskOf(file, animator.Mask)),
      spine: isTurned && turn ? toQuaternion(turn) : null,
      sprint: await this.sprintOf(
        file,
        scripts.find((x) => x.SprintPose)
      ),
      swing: swingOf(animator),
    }
  }

  private async scriptsOf({ file, nodes }: Model): Promise<any[]> {
    const scripts = await this.figures.scripts(file, await file.read(file.getObject(nodes[0].gameObject)!))
    return (await Promise.all(scripts.map(({ info, script }) => (script ? file.read(info) : null)))).filter((x) => x)
  }

  private async clipsOf(from: Map<string, AssetKey>, mask?: Set<number> | null) {
    const out: HoldClips = {}
    for (const first of Object.keys(POSES) as HoldPose[]) {
      let pose: HoldPose | undefined = first
      while (pose && !from.has(POSES[pose])) pose = INSTEAD[pose]
      const clip = pose && (await this.clip(from.get(POSES[pose])!))
      if (clip) out[first] = masked(clip, mask)
    }
    return out
  }

  /** Newer tools, melee weapons and grenades don't swap clips of the player, but have a small animator for their arm. */
  private async ownPoses(file: AssetFile, { ChildController }: any) {
    const out = new Map<string, AssetKey>()
    const all = await Promise.all((await clipsOfController(this.library.db, file, ChildController)).map(async (key) => ({ key, name: await this.library.clipName(key) })))
    // A lit torch and the like have longer names.
    all.sort((a, b) => a.name.length - b.name.length)
    for (const pose of ['idle', 'aim'] as const) {
      const found = all.find((x) => OWN_POSES[pose].test(x.name))
      if (found) out.set(POSES[pose], found.key)
    }
    return out
  }

  /** The bones that something moves. Null for all of them. */
  private async maskOf(file: AssetFile, pointer: any) {
    const found = await this.library.db.resolve(file, pointer)
    if (!found) return null
    const names = new Set<string>()
    for (const { m_Path, m_Weight } of (await found.file.read(found.info)).m_Elements ?? []) if (m_Weight > 0) names.add(m_Path.slice(m_Path.lastIndexOf('/') + 1))
    const bones = await this.figures.skeleton()
    return new Set(bones.flatMap(({ name }, i) => (names.has(name) ? [i] : [])))
  }

  private async sprintOf(file: AssetFile, script: any): Promise<HeldData['sprint']> {
    const key = script && (await this.figures.keyOf(file, script.SprintPose))
    const clip = key && (await this.clip(key))
    if (!clip) return null
    const times = (script.WeightBySpeed?.m_Curve ?? []).map((x: any) => x.time * script.MaxSpeed)
    return { clip: masked(clip, await this.maskOf(file, script.Mask)), speeds: [times[0] ?? 0, times.at(-1) ?? script.MaxSpeed] }
  }

  private clip(key: AssetKey) {
    let pending = this.clips.get(key)
    if (!pending) {
      pending = this.readClip(key).catch(() => null)
      this.clips.set(key, pending)
    }
    return pending
  }

  private async readClip(key: AssetKey) {
    this.skeleton ??= this.readSkeleton()
    const { bones, moved } = await this.skeleton
    const clip = await this.library.clip(key)
    if (!clip) return null
    const all = onBones(clip, bones)
    return { ...all, tracks: all.tracks.filter((x) => x.kind !== 'scale' && moved.has(x.path)) }
  }

  private async readSkeleton() {
    const bones = await this.figures.skeleton()
    const moved = new Set<number>()
    bones.forEach(({ name, parent }, i) => {
      if (name === HOLD_ROOT || moved.has(parent)) moved.add(i)
    })
    return { bones, moved }
  }
}

const masked = (clip: ClipData, mask?: Set<number> | null) => (mask ? { ...clip, tracks: clip.tracks.filter((x) => mask.has(x.path)) } : clip)

function swingOf(animator: any): HeldData['swing'] {
  const last = animator?.PlayerVelocityMultiplier?.m_Curve?.at(-1)
  return last && last.value < 1 ? { part: 1 - last.value, speed: animator.PlayerVelocityCap } : null
}

/** The way Unity turns by angles: around Z, then X, then Y. */
function toQuaternion({ x, y, z }: { x: number; y: number; z: number }): [number, number, number, number] {
  const [a, b, c] = [x, y, z].map((degrees) => (degrees * Math.PI) / 360)
  const [sx, sy, sz] = [Math.sin(a), Math.sin(b), Math.sin(c)]
  const [cx, cy, cz] = [Math.cos(a), Math.cos(b), Math.cos(c)]
  return [cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz]
}
