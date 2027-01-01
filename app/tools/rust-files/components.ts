import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from './asset-source'
import { type AssetKey, assetKey } from './unity/asset-database'
import type { PPtr } from './unity/serialized-file'
import { NodeKind, type TypeTreeNode } from './unity/type-tree'

/** An object of a prefab: the prefab itself, or something in it. */
export interface PrefabObject {
  key: AssetKey
  name: string
  isActive: boolean
  layer: number
  /** How many objects are right in it. */
  count: number
}

/** Some of the objects in another one. A monument has thousands. */
export interface PrefabObjects {
  objects: PrefabObject[]
  /** Where the next ones start, or null after the last. */
  next: number | null
}

/** A component, or an object of an asset file. */
export interface Inspected {
  key: AssetKey
  type: string
  isScript: boolean
  /** Components go by their type, so they have none. */
  name: string
  /** Null for what can't be turned off. */
  isOn: boolean | null
}

export interface Field {
  name: string
  value: FieldValue
}

/** Only Unity's files say what is on or off. In Ferrite's that is a 0 or 1. */
export type FieldValue = null | number | bigint | boolean | string | FieldGroup | FieldItems | FieldLink | FieldNone | FieldText

export interface FieldGroup {
  kind: 'group'
  /** What Unity's files call it, like Quaternionf. Ferrite's don't say. */
  type: string
  fields: Field[]
}

export interface FieldItems {
  kind: 'items'
  /** The first ones. `count` is how many there are. */
  items: FieldValue[]
  count: number
}

/** Another object or asset. Without a name it isn't in the open files. */
export interface FieldLink {
  kind: 'link'
  name: string
  type: string
  /** Only of what has a file of its own. */
  path: string
}

/** A reference to nothing, and what it could be to if the files say that. */
export interface FieldNone {
  kind: 'none'
  type: string
}

/** The start of a long text. `count` is how many characters it has. */
export interface FieldText {
  kind: 'text'
  text: string
  count: number
}

export interface ComponentSource {
  db: AssetSource
  /** What a key from here leads to. */
  find: (key: AssetKey) => Promise<ResolvedAsset | null>
  pathOf: (found: ResolvedAsset) => Promise<string>
  pathOfGuid: (guid: string) => Promise<string | undefined>
}

const CLASS_GAMEOBJECT = 1
const CLASS_MATERIAL = 21
const CLASS_TEXTASSET = 49
const CLASS_MONOBEHAVIOUR = 114
const MOST_OBJECTS = 200
const MOST_ITEMS = 300
/** How many items of lists in lists are sent in all, more or less. Few in each of many, but no fewer than a handful. */
const ITEMS_IN_ALL = 2000
const FEWEST_ITEMS = 5
const MOST_TEXT = 20_000
/** Unity's mark for a byte that is either on or off. */
const IS_SWITCH = 0x100

/** What Unity calls its kinds of objects, by the number its files have for them. */
const CLASS_NAMES: Record<number, string> = {
  1: 'GameObject', 4: 'Transform', 20: 'Camera', 21: 'Material', 23: 'MeshRenderer', 28: 'Texture2D', 33: 'MeshFilter', 43: 'Mesh', 48: 'Shader', 49: 'TextAsset',
  54: 'Rigidbody', 59: 'HingeJoint', 64: 'MeshCollider', 65: 'BoxCollider', 72: 'ComputeShader', 74: 'AnimationClip', 81: 'AudioListener', 82: 'AudioSource', 83: 'AudioClip',
  84: 'RenderTexture', 86: 'CustomRenderTexture', 89: 'Cubemap', 90: 'Avatar', 91: 'AnimatorController', 95: 'Animator', 96: 'TrailRenderer', 108: 'Light', 111: 'Animation',
  117: 'Texture3D', 119: 'Projector', 120: 'LineRenderer', 121: 'Flare', 124: 'Behaviour', 126: 'NavMeshProjectSettings', 128: 'Font', 134: 'PhysicsMaterial', 135: 'SphereCollider', 136: 'CapsuleCollider',
  137: 'SkinnedMeshRenderer', 138: 'FixedJoint', 144: 'CharacterJoint', 146: 'WheelCollider', 153: 'ConfigurableJoint', 154: 'TerrainCollider', 156: 'TerrainData',
  167: 'AudioReverbZone', 169: 'AudioLowPassFilter', 182: 'WindZone', 183: 'Cloth', 187: 'Texture2DArray', 198: 'ParticleSystem', 199: 'ParticleSystemRenderer', 205: 'LODGroup',
  212: 'SpriteRenderer', 213: 'Sprite', 215: 'ReflectionProbe', 218: 'Terrain', 221: 'AnimatorOverrideController', 222: 'CanvasRenderer', 223: 'Canvas', 224: 'RectTransform',
  225: 'CanvasGroup', 241: 'AudioMixerController', 243: 'AudioMixerGroupController', 245: 'AudioMixerSnapshotController', 319: 'AvatarMask', 1011: 'AvatarMask', 320: 'PlayableDirector', 328: 'VideoPlayer',
  329: 'VideoClip', 181963792: 'Preset', 612988286: 'SpriteAtlasAsset', 330: 'ParticleSystemForceField', 687078895: 'SpriteAtlas', 850595691: 'LightingSettings', 206: 'BlendTree', 1101: 'AnimatorStateTransition', 1102: 'AnimatorState', 1107: 'AnimatorStateMachine', 1542919678: 'StreamingController', 1818360609: 'RotationConstraint', 1953259897: 'TerrainLayer',
}

/** What is shown some other way, or is only about how the files are made. */
const LEFT_OUT = new Set(['m_GameObject', 'm_Script', 'm_Enabled', 'm_Name', 'm_Father', 'm_Children', 'm_ObjectHideFlags', 'm_CorrespondingSourceObject', 'm_PrefabInstance', 'm_PrefabAsset', 'm_EditorHideFlags', 'm_EditorClassIdentifier', 'm_RootOrder', 'm_LocalEulerAnglesHint', 'm_ConstrainProportionsScale'])
const VERSION = 'serializedVersion'

const withoutEnding = (name: string) => name.replace(/\.prefab$/, '')
const lastOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** In Unity's files the root of a prefab is named after its path. */
const isPath = (name: string) => name.endsWith('.prefab') && name.includes('/')
const typeInPointer = (node?: TypeTreeNode) => /^PPtr<\$?(.+)>$/.exec(node?.type ?? '')?.[1] ?? ''
const memberOf = (node: TypeTreeNode | undefined, name: string) => node?.children.find((x) => x.name === name)
const itemOf = (node?: TypeTreeNode) => (node?.kind === NodeKind.ArrayWrapper ? node.children[0] : node?.kind === NodeKind.Array ? node : undefined)?.children[1]

const isGroup = (value: FieldValue): value is FieldGroup => value !== null && typeof value === 'object' && value.kind === 'group'
const shortened = (text: string): string | FieldText => (text.length > MOST_TEXT ? { kind: 'text', text: text.slice(0, MOST_TEXT), count: text.length } : text)

/** Where values come from, and the objects that only exist in there by their number. */
interface Origin {
  file: AssetFile
  references: Map<string, { type: { class: string }; data: any; tree?: TypeTreeNode | null }>
}

/** Reads what a prefab is made of: its objects, their components, and the values in those. Those of any other asset, too. */
export class ComponentReader {
  constructor(private readonly source: ComponentSource) {}

  /** The object of a prefab itself, which Unity's files always have turned off. */
  async root(file: AssetFile, transform: AssetObject): Promise<PrefabObject> {
    return { ...(await this.object(file, transform)), isActive: true }
  }

  async objectsIn(key: AssetKey, from: number): Promise<PrefabObjects> {
    const found = await this.source.find(key)
    const children: PPtr[] = found ? ((await found.file.read(found.info)).m_Children ?? []) : []
    const to = from + MOST_OBJECTS
    const inside = await Promise.all(children.slice(from, to).map((x) => this.source.db.resolve(found!.file, x)))
    return { objects: await Promise.all(inside.flatMap((x) => (x ? [this.object(x.file, x.info)] : []))), next: to < children.length ? to : null }
  }

  async componentsOf(key: AssetKey): Promise<Inspected[]> {
    const { db } = this.source
    const transform = await this.source.find(key)
    const owner = transform && (await db.resolve(transform.file, (await transform.file.read(transform.info)).m_GameObject))
    const pointers: { component: PPtr }[] = owner ? ((await owner.file.read(owner.info)).m_Component ?? []) : []
    const found = await Promise.all(pointers.map((x) => db.resolve(owner!.file, x.component)))
    return Promise.all(
      found.flatMap((x) => (x ? [x] : [])).map(async ({ file, info }) => {
        const { m_Enabled: isOn } = await file.readUntil(info, 'm_Enabled')
        return { ...(await this.inspected({ file, info })), isOn: isOn === undefined ? null : !!isOn }
      })
    )
  }

  /** What is in an asset file. */
  describe(found: ResolvedAsset[]): Promise<Inspected[]> {
    return Promise.all(found.map(async (x) => ({ ...(await this.inspected(x)), name: (await this.nameOf(x)).name })))
  }

  private async inspected(found: ResolvedAsset): Promise<Inspected> {
    return { key: assetKey(found.file, found.info.pathID), type: await this.typeOf(found), isScript: found.info.classID === CLASS_MONOBEHAVIOUR, name: '', isOn: null }
  }

  async fields(key: AssetKey): Promise<Field[] | null> {
    const found = await this.source.find(key)
    if (!found) return null
    const { file, info } = found
    const data = await file.read(info)
    const types = file.typesOf?.(info) ?? undefined
    if (info.classID === CLASS_TEXTASSET) return [{ name: 'text', value: shortened(data.m_Script) }]
    const referenced: any[] = data.references?.RefIds ?? []
    const from: Origin = { file, references: new Map(referenced.map((x) => [String(x.rid), x])) }
    const fields = await this.fieldsOf(from, data, Object.keys(data).filter((x) => !LEFT_OUT.has(x) && data[x]?.RefIds === undefined), types)
    // What a shader takes is all there is to a material.
    return info.classID === CLASS_MATERIAL ? fields.flatMap((x) => (x.name === 'm_SavedProperties' && isGroup(x.value) ? x.value.fields : [x])) : fields
  }

  private async object(file: AssetFile, transform: AssetObject): Promise<PrefabObject> {
    const { m_GameObject, m_Children = [] } = await file.read(transform)
    const owner = await this.source.db.resolve(file, m_GameObject)
    const { m_Name: name = '', m_IsActive: isActive = true, m_Layer: layer = 0 } = owner ? await owner.file.read(owner.info) : {}
    return { key: assetKey(file, transform.pathID), name: isPath(name) ? withoutEnding(lastOf(name)) : name, isActive: !!isActive, layer, count: m_Children.length }
  }

  private async typeOf({ file, info }: ResolvedAsset): Promise<string> {
    if (info.classID !== CLASS_MONOBEHAVIOUR) return CLASS_NAMES[info.classID] ?? ''
    return lastOf((await this.source.db.scriptName(file, info)).replaceAll('.', '/'))
  }

  private fieldsOf(from: Origin, data: any, names: string[], types?: TypeTreeNode, budget = ITEMS_IN_ALL): Promise<Field[]> {
    return Promise.all(names.filter((x) => x !== VERSION).map(async (name) => ({ name, value: await this.value(from, data[name], budget, memberOf(types, name)) })))
  }

  private async value(from: Origin, value: any, budget: number, type?: TypeTreeNode): Promise<FieldValue> {
    if (value === null || value === undefined) return null
    if (typeof value === 'string') return shortened(value)
    if (typeof value !== 'object') return type && type.type === 'UInt8' && type.metaFlag & IS_SWITCH ? !!value : value
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      const list = value as unknown[]
      const item = itemOf(type)
      const shown = Math.min(list.length, MOST_ITEMS, Math.max(FEWEST_ITEMS, Math.floor(budget)))
      return { kind: 'items', count: list.length, items: await Promise.all(Array.from(list.slice(0, shown), (x) => this.value(from, x, budget / shown, item))) }
    }
    if ('m_PathID' in value) return this.link(from.file, value, typeInPointer(type))
    const names = Object.keys(value).filter((x) => x !== VERSION)
    if (names.length === 1) {
      if (names[0] === 'm_Bits') return value.m_Bits
      if (names[0] === 'guid') return value.guid ? this.linkByGuid(String(value.guid)) : { kind: 'none', type: type?.type ?? '' }
      if (names[0] === 'rid') return this.referenced(from, String(value.rid), budget)
    }
    return { kind: 'group', type: type?.type ?? '', fields: await this.fieldsOf(from, value, names, type, budget) }
  }

  /** What a [SerializeReference] field holds. One that is in itself isn't shown again. */
  private async referenced(from: Origin, id: string, budget: number): Promise<FieldValue> {
    const found = from.references.get(id)
    if (!found?.data) return { kind: 'none', type: found?.type.class ?? '' }
    const references = new Map(from.references)
    references.delete(id)
    return { kind: 'group', type: found.type.class, fields: await this.fieldsOf({ ...from, references }, found.data, Object.keys(found.data), found.tree ?? undefined, budget) }
  }

  private async linkByGuid(guid: string): Promise<FieldLink> {
    const path = (await this.source.pathOfGuid(guid)) ?? ''
    return { kind: 'link', name: lastOf(path) || guid, type: '', path }
  }

  private async link(file: AssetFile, pointer: PPtr, expected: string): Promise<FieldLink | FieldNone> {
    if (pointer.m_PathID === 0n) return { kind: 'none', type: expected }
    const found = await this.source.db.resolve(file, pointer)
    if (!found) return { kind: 'link', name: '', type: expected, path: '' }
    const [{ name, owner }, type] = await Promise.all([this.nameOf(found), this.typeOf(found)])
    const path = isPath(name) ? name.toLowerCase() : (await this.source.pathOf(found)) || (owner ? await this.source.pathOf(owner) : '')
    return { kind: 'link', name: (isPath(name) ? withoutEnding(lastOf(name)) : name) || lastOf(path) || type, type, path }
  }

  /** A component goes by the name of the object it is on, its owner. */
  private async nameOf({ file, info }: ResolvedAsset): Promise<{ name: string; owner: ResolvedAsset | null }> {
    const { m_GameObject, m_Name = '' } = await file.readUntil(info, 'm_Name').catch(() => ({}) as any)
    const owner = info.classID !== CLASS_GAMEOBJECT && m_GameObject ? await this.source.db.resolve(file, m_GameObject) : null
    return { name: owner ? ((await owner.file.readUntil(owner.info, 'm_Name')).m_Name ?? '') : m_Name, owner }
  }
}
