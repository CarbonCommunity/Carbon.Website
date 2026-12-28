import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from '../asset-source'
import { plus, rotate, STRAIGHT, type Three, times, type Turn } from './space'

/** What there has to be at a place next to a block, or can't be. */
export interface PlaceCheck {
  /** Whether a point is in the ground, one of several has to pass, or how far something leans. */
  kind: 'ground' | 'any' | 'upright'
  /** From the block. */
  at: Three
  /** For `ground`: true when it has to be in there. */
  wants: boolean
  /** For `any`. */
  of?: PlaceCheck[]
  /** For `upright`: at most so many degrees. */
  degrees?: number
}

/** Where a block goes onto others, or others onto it. Two connect that are of the same kind, one male and one female. */
export interface BlockSocket {
  kind: 'construction' | 'stability' | 'neighbour' | 'corner' | 'terrain' | 'other'
  /** The way the game names it, as in "foundation/sockets/foundation-top/1". Conditions of the block's parts go by it. */
  name: string
  position: Three
  rotation: Turn
  isMale: boolean
  /** Connects, but the block isn't put down by it. */
  isMaleDummy: boolean
  isFemale: boolean
  isFemaleDummy: boolean
  /** Takes only one. */
  isSingle: boolean
  /** Blocks connected here still can't be in each other. */
  isStrict: boolean
  /** The box to look at to pick it, turned and placed like the socket. For the ones that aren't exact, it is how close is close enough. */
  center: Three
  size: Three
  /** For `construction`: foundation, floor, wall… as the game numbers them, and those of boats apart. */
  type: number
  isBoat: boolean
  /** Can be turned by this many degrees there, starting from `turnOffset`. 0 when it goes only one way. */
  turns: number
  turnOffset: number
  /** The other one doesn't let it be turned. */
  isFixed: boolean
  /** Only when looking the way it faces there, turned by `angle`: up to half of `within` off, in degrees. */
  facing?: { angle: number; within: number }
  /** For `terrain`: how far up and down it can go (m). */
  height: number
  checks: PlaceCheck[]
}

/** Nothing of these blocks may be in here when it is put down. */
export interface BlockVolume {
  kind: 'box' | 'round'
  position: Three
  rotation: Turn
  /** Half of each side, or how long and wide something round is. */
  size: Three
  /** Only these prefabs count, or all but these. */
  only?: string[]
  except?: string[]
  /** Unless it is put down by one of these sockets. */
  skips: string[]
}

/** What a block can be made of. */
export interface BlockLook {
  /** 0 twigs, 1 wood, 2 stone, 3 sheet metal, 4 armored. */
  grade: number
  /** The number of the skin, 0 for none. */
  skin: string
  name: string
  about: string
  /** The path of its picture in the hammer's menu. Twigs have none. */
  icon: string
  /** What is drawn, together with its parts (see skin-parts.ts). */
  path: string
  cost: { item: string; shortName: string; amount: number }[]
}

/** One of the things the building plan puts down. */
export interface Block {
  path: string
  name: string
  about: string
  /** The path of a picture. */
  icon: string
  /** The name conditions ask for, like "foundation_triangle". */
  token: string
  /** Not in the menu: the other way around of one that is. */
  isMirror: boolean
  /** The path of the one that goes the other way around. */
  mirror?: string
  canTurn: boolean
  /** Degrees around y that turning it once is. */
  turn: number
  center: Three
  extents: Three
  looks: BlockLook[]
  sockets: BlockSocket[]
  volumes: BlockVolume[]
  /** Points that a wall which isn't connected has to stay away from. */
  points: Three[]
}

const PLAN = 'assets/prefabs/tools/planner/building_planner.entity.prefab'
const FOLDER = 'assets/prefabs/building core/'
const CLASS_MONOBEHAVIOUR = 114
/** The layer walls and floors are on. */
const CONSTRUCTION = 1 << 21
const SOCKETS: Record<string, BlockSocket['kind']> = { ConstructionSocket: 'construction', StabilitySocket: 'stability', NeighbourSocket: 'neighbour', CornerSocket: 'corner', Socket_Terrain: 'terrain', Socket_Base: 'other', Socket_Specific: 'other', Socket_Specific_Female: 'other', Socket_Free: 'other', Socket_Water: 'other' }

const three = ({ x, y, z }: any): Three => [Number(x), Number(y), Number(z)]
const isOn = (x: unknown) => Number(x) > 0

interface Place {
  position: Three
  rotation: Turn
}

interface Files {
  db: AssetSource
  prefabRoot: (path: string) => Promise<{ file: AssetFile; root: AssetObject } | null>
  /** The path of what a guid stands for. */
  pathOfGuid: (guid: string) => Promise<string | undefined>
  /** The path of a picture. */
  pathOf: (found: ResolvedAsset) => Promise<string>
  /** The paths of all prefabs. */
  prefabs: string[]
}

/** Everything the building plan can put down, in the order of its menu, and the ones that go the other way around after that. */
export async function readBlocks(files: Files): Promise<Block[]> {
  const { db, prefabRoot, pathOfGuid, prefabs } = files
  const plan = await prefabRoot(PLAN)
  if (!plan) return []
  const called = new Map<string, string>()
  for (const path of prefabs) {
    const name = path.slice(path.lastIndexOf('/') + 1, -'.prefab'.length)
    if (!called.has(name) || path.startsWith(FOLDER)) called.set(name, path)
  }
  const pathOfComponent = async (file: AssetFile, pointer: any) => {
    const found = await db.resolve(file, pointer)
    const owner = found && (await db.resolve(found.file, (await found.file.read(found.info)).m_GameObject))
    if (!owner) return ''
    // It points at a copy that has the name of the prefab, but not the folder it is in.
    return called.get(String((await owner.file.read(owner.info)).m_Name).toLowerCase()) ?? ''
  }
  const paths: string[] = []
  for (const { name, data } of await componentsOf(db, plan.file, plan.root)) {
    if (name !== 'Planner') continue
    for (const pointer of data.buildableList ?? []) paths.push(await pathOfComponent(plan.file, pointer))
  }
  const read = async (path: string, isMirror: boolean) => {
    const found = path ? await prefabRoot(path) : null
    return found && new BlockFile(files, found.file, pathOfComponent).read(path, found.root, isMirror)
  }
  const blocks = (await Promise.all(paths.map((x) => read(x, false)))).filter((x) => x !== null)
  const mirrors = await Promise.all(blocks.map(async (x) => (x.mirror ? ((await pathOfGuid(x.mirror)) ?? '').toLowerCase() : '')))
  blocks.forEach((x, i) => (x.mirror = mirrors[i] || undefined))
  const known = new Set(blocks.map((x) => x.path))
  const others = (await Promise.all([...new Set(mirrors)].filter((x) => x && !known.has(x)).map((x) => read(x, true)))).filter((x) => x !== null)
  for (const other of others) other.mirror = blocks.find((x) => x.mirror === other.path)?.path
  return [...blocks, ...others]
}

async function componentsOf(db: AssetSource, file: AssetFile, transform: AssetObject) {
  const owner = file.getObject((await file.read(transform)).m_GameObject.m_PathID)
  const out: { name: string; data: any }[] = []
  for (const { component } of owner ? (await file.read(owner)).m_Component ?? [] : []) {
    const found = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
    if (found?.classID === CLASS_MONOBEHAVIOUR) out.push({ name: await db.scriptName(file, found), data: await file.read(found) })
  }
  return out
}

/** Reads one of them. */
class BlockFile {
  private readonly sockets: BlockSocket[] = []
  private readonly volumes: BlockVolume[] = []
  private readonly points: Three[] = []

  constructor(
    private readonly files: Files,
    private readonly file: AssetFile,
    private readonly pathOfComponent: (file: AssetFile, pointer: any) => Promise<string>
  ) {}

  async read(path: string, root: AssetObject, isMirror: boolean): Promise<Block | null> {
    const { file, files: { db, pathOf } } = this
    const own = await componentsOf(db, file, root)
    const about = own.find((x) => x.name === 'Construction')?.data
    const entity = own.find((x) => x.data.bounds && 'grade' in x.data)?.data
    if (!about || !entity) return null
    const icon = await db.resolve(file, about.info.icon)
    const multiplier = Number(about.costMultiplier) || 1
    const looks = await this.looksOf(own.filter((x) => x.name === 'ConstructionGrade').map((x) => x.data), multiplier)
    for (const child of (await file.read(root)).m_Children ?? []) await this.visit(child, { position: [0, 0, 0], rotation: STRAIGHT }, null)
    return {
      path,
      name: about.info.name.legacyEnglish,
      about: about.info.description.legacyEnglish,
      token: about.info.name.token,
      icon: icon ? await pathOf(icon) : '',
      isMirror,
      ...(about.mirroredVariant?.guid ? { mirror: about.mirroredVariant.guid } : {}),
      canTurn: isOn(about.canRotateBeforePlacement),
      turn: Number(about.rotationAmount.y),
      center: three(entity.bounds.m_Center),
      extents: three(entity.bounds.m_Extent),
      looks,
      sockets: this.sockets,
      volumes: this.volumes,
      points: this.points,
    }
  }

  private async looksOf(grades: any[], multiplier: number): Promise<BlockLook[]> {
    const { file, files: { db, pathOf, pathOfGuid } } = this
    const looks: BlockLook[] = []
    for (const { gradeBase, skinObject } of grades) {
      const found = await db.resolve(file, gradeBase)
      const path = found && (await pathOfGuid(skinObject.guid))
      if (!found || !path) continue
      const grade = await found.file.read(found.info)
      const called = String(grade.upgradeMenu?.name?.legacyEnglish ?? '').replace(/^Upgrade to /, '')
      const icon = await db.resolve(found.file, grade.upgradeMenu?.icon)
      const cost = await Promise.all((grade.baseCost ?? []).map(async ({ itemDef, amount }: any) => {
        const item = await db.resolve(found.file, itemDef)
        const { displayName, shortname = '' } = item ? await item.file.read(item.info) : {}
        return { item: displayName?.legacyEnglish ?? '', shortName: shortname, amount: Math.ceil(amount * multiplier) }
      }))
      // Some skins still have the text of what they were copied from.
      const isTaken = !called || looks.some((x) => x.name === called)
      looks.push({ grade: Number(grade.type), skin: String(grade.skin), name: isTaken ? readable(grade.m_Name) : called, about: String(grade.upgradeMenu?.description?.legacyEnglish ?? '').trim(), icon: icon ? await pathOf(icon) : '', path: path.toLowerCase(), cost })
    }
    // From weak to strong, and the plain one of each before its skins.
    return looks.map((look, i) => ({ look, i })).sort((a, b) => a.look.grade - b.look.grade || a.i - b.i).map((x) => x.look)
  }

  /** `above` is the socket that what is checked down here belongs to. */
  private async visit(pointer: any, from: Place, above: PlaceCheck[] | null) {
    const { file, files: { db } } = this
    const transform = file.getObject(pointer.m_PathID)
    if (!transform) return
    const { m_LocalPosition, m_LocalRotation: r, m_Children = [] } = await file.read(transform)
    const here: Place = { position: plus(from.position, rotate(from.rotation, three(m_LocalPosition))), rotation: times(from.rotation, [r.x, r.y, r.z, r.w]) }
    let checks = above
    for (const { name, data } of await componentsOf(db, file, transform)) {
      if (name in SOCKETS) {
        const socket = socketOf(SOCKETS[name], data, here)
        this.sockets.push(socket)
        checks = socket.checks
      } else if (name === 'SocketMod_TerrainCheck') checks?.push({ kind: 'ground', at: here.position, wants: isOn(data.wantsInTerrain) })
      else if (name === 'SocketMod_AngleCheck') checks?.push({ kind: 'upright', at: here.position, wants: true, degrees: Number(data.withinDegrees) })
      else if (name === 'SocketMod_Grouping' && checks) {
        const of: PlaceCheck[] = []
        checks.push({ kind: 'any', at: here.position, wants: true, of })
        checks = of
      } else if (name === 'BuildingProximity') this.points.push(here.position)
      else if (name.startsWith('DeployVolume')) await this.takeVolume(name, data, here)
    }
    for (const child of m_Children) await this.visit(child, here, checks)
  }

  private async takeVolume(name: string, data: any, { position, rotation }: Place) {
    if (!(Number(data.layers?.m_Bits ?? 0) & CONSTRUCTION)) return
    const shape = name === 'DeployVolumeOBB' ? { kind: 'box' as const, center: three(data.bounds.m_Center), size: three(data.bounds.m_Extent).map(Math.abs) as Three }
      : name === 'DeployVolumeSphere' ? { kind: 'round' as const, center: three(data.center), size: [data.radius, data.radius, data.radius] as Three }
      : name === 'DeployVolumeCapsule' ? { kind: 'round' as const, center: three(data.center), size: [data.radius, Math.max(data.radius, data.height / 2 + data.radius), data.radius] as Three }
      : null
    // The ones around all of a block only matter for other things than blocks.
    if (!shape) return
    const list = await Promise.all((data.entityList ?? []).map((x: any) => this.pathOfComponent(this.file, x).catch(() => '')))
    const named = { ...(list.length ? { [Number(data.entityMode) === 1 ? 'only' : 'except']: list.filter(Boolean) } : {}) }
    this.volumes.push({ kind: shape.kind, position: plus(position, rotate(rotation, shape.center)), rotation, size: shape.size, ...named, skips: data.skipWhenAttachedAt ?? [] })
  }
}

function socketOf(kind: BlockSocket['kind'], data: any, { position, rotation }: Place): BlockSocket {
  return {
    kind, position, rotation,
    name: data.socketName,
    isMale: isOn(data.male),
    isMaleDummy: isOn(data.maleDummy),
    isFemale: isOn(data.female),
    isFemaleDummy: isOn(data.femaleDummy),
    isSingle: isOn(data.monogamous),
    isStrict: isOn(data.checkClippingWhenConnected),
    center: three(data.selectCenter),
    size: three(data.selectSize),
    type: Number(data.socketType ?? 0),
    isBoat: Number(data.blockType ?? 0) === 1,
    turns: Number(data.rotationDegrees ?? 0),
    turnOffset: Number(data.rotationOffset ?? 0),
    isFixed: isOn(data.restrictPlacementRotation),
    ...(isOn(data.restrictPlacementAngle) ? { facing: { angle: Number(data.faceAngle), within: Number(data.angleAllowed) } } : {}),
    height: Number(data.placementHeight ?? 0),
    checks: [],
  }
}

/** "scrap_king" as "Scrap King". */
const readable = (name: string) => name.split('_').map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ')
