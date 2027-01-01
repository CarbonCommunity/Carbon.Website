import { readAmbience } from './ambience'
import { COLOR_SETS, type ColorSets, readColorSets } from './building/colors'
import { type Block, readBlocks } from './building/blocks'
import { readSkinParts, type SkinParts } from './building/skin-parts'
import { readUpkeep } from './building/upkeep'
import { readClimate } from './climate'
import { ComponentReader } from './components'
import { readFootsteps } from './footsteps'
import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from './asset-source'
import { type AnimationInfo, fitClip, movesAny, pathsOfRig, pointsAlike, readAnimators } from './animations'
import type { Catalog, Picture, PrefabFacts, Socket, Sound } from './catalog'
import { type AssetKey, assetKey } from './unity/asset-database'
import { backwards, endsOpen, type DoorData, type DoorMove, pickDoorClips, readDoorEffects, readSlidingDoor } from './door'
import { dimmed, type EntityLooks, plainMaterial, splitState } from './entity-state'
import { type EffectData, type EffectSound, readEffect, readEmitters } from './effect'
import type { FontData } from './font'
import { type Gait, readGait } from './gait'
import { type Mount, readMount } from './mounts'
import { joined, type Nested } from './nested'
import { CLASS_RECTTRANSFORM, findCanvases, type InterfaceData, InterfaceReader, type InterfaceSprite } from './interface'
import type { Skin, Skinnable } from './skin'
import type { ClipData } from './unity/clip'
import { readPlaying } from './unity/motion'
import type { MaterialData } from './unity/material'
import type { MeshData } from './unity/mesh'
import { poseMesh, poseOf } from './unity/posed-mesh'
import { extractHierarchy, sceneRoots, type TemplateData } from './unity/scene-extract'
import { findParts, type PrefabParts } from './parts'
import { readStock, type Stock } from './stock'
import { readZones, type Zone } from './zones'
import { type GrowthRule, readGrowth, readSpawnRules, readSpread, type SpawnRule } from './spawn-rules'
import { type PlacedPrefab, type PrefabStamp, readPlaced, readStamp, readWorldRules, type RuleSource, type WorldRules } from './world-rules'
import { looksOf, readSwitches, stateOf, type Switches } from './unity/switches'
import { mipByteSize, type TextureData } from './unity/texture'

/** Level scene roots that the viewer draws itself (terrain, water, sky) or that hold no visuals. */
const LEVEL_SKIP_ROOTS = new Set(['Main Camera', 'Sky Dome', 'Ocean', 'Water System', 'Terrain', 'Spawn Points', 'Game Setup', 'World Setup', 'Water Bodies'])

export interface LibraryInfo {
  bundles: number
  unreadable: number
  nodes: number
  totalBytes: number
  unityRevision: string
  hasManifest: boolean
  prefabCount: number
  /** Monuments come with the recyclers, doors and other entities the server spawns in them. */
  hasEntities: boolean
}

/** A picture and, for a sprite, the edges that keep their size when it is sliced. */
export interface FoundTexture {
  texture: TextureData
  border: Picture['border']
}

export interface TerrainTextureSet {
  albedo: TextureData | null
  normal: TextureData | null
}

/** A path mesh generator's inputs (GenerateRoadMeshes / GenerateRailMeshes): a segment mesh per LOD, bent along each path. */
export interface PathMeshSet {
  meshes: AssetKey[]
  material: AssetKey | null
  /** Roads only: the ring road's material. */
  ringMaterial: AssetKey | null
}

/** One FoliagePlacement (the grass, flowers and pebbles FoliageGrid scatters near the camera). */
export interface FoliageRule {
  name: string
  /** Instances per square metre. */
  density: number
  heightOffset: number
  splat: number
  biome: number
  topologyAny: number
  topologyAll: number
  topologyNot: number
  cutoff: number
  fade: number
  filterScaling: number
  randomScaling: number
  rangeMin: number
  rangeMax: number
  rangeFade: number
  distanceDensity: number
  distanceScaling: number
  material: AssetKey | null
  /** mesh0..mesh2, near to far. */
  meshes: (AssetKey | null)[]
}

/** What the procedural map scene adds on top of placed prefabs: road / rail meshes and the grass rules. */
export interface ProceduralAssets {
  roads: PathMeshSet | null
  rails: PathMeshSet | null
  foliage: FoliageRule[]
  foliageCellSize: number
  /** What the ground of procedural maps looks like. */
  terrain: TerrainLook | null
}

/** The game's TerrainConfig, the parts that are drawn. */
export interface TerrainLook {
  textureBundle: string
  albedoArrays: string[]
  normalArrays: string[]
  splats: { name: string; biomes: SplatLook[]; tiling: number; uvMixMult: number; uvMixStart: number; uvMixDist: number }[]
}

export interface SplatLook {
  color: [number, number, number, number]
  overlay: [number, number, number, number]
  smoothness: number
  normalIntensity: number
  blendFactor: number
  blendFalloff: number
}

const CLASS_MONOBEHAVIOUR = 114
const CONTENT_BUNDLE = 'shared/content.bundle'
const ITEM_SKINS = 'assets/skins.asset'
const MANIFEST = 'assets/manifest.asset'
const BIOMES = ['Arid', 'Temperate', 'Tundra', 'Arctic', 'Jungle']

const rgba = (c: any): [number, number, number, number] => [c?.r ?? 1, c?.g ?? 1, c?.b ?? 1, c?.a ?? 1]

const readSocket = (slot: any): Socket => ({ name: slot.niceName ?? '', type: slot.type ?? 0, position: [slot.handlePosition?.x ?? 0, slot.handlePosition?.y ?? 0, slot.handlePosition?.z ?? 0] })

function readTerrain(data: any): TerrainLook | null {
  if (!data?.Splats?.length || !data.AlbedoArrays?.length) {
    return null
  }
  const paths = (list: any[]) => list.map((x) => String(x._path ?? ''))
  return {
    textureBundle: data.AlbedoArrays[0]._bundleName ?? '',
    albedoArrays: paths(data.AlbedoArrays),
    normalArrays: paths(data.NormalArrays ?? []),
    splats: data.Splats.map((x: any) => ({
      name: x.Name,
      biomes: BIOMES.map((biome) => {
        // Files from before a biome was added have its colours under the ones of the temperate one.
        const overlay = x[`${biome}Overlay`] ?? x.TemperateOverlay ?? {}
        return {
          color: rgba(x[`${biome}Color`] ?? x.TemperateColor),
          overlay: rgba(overlay.Color),
          smoothness: overlay.Smoothness ?? 0,
          normalIntensity: overlay.NormalIntensity ?? 1,
          blendFactor: overlay.BlendFactor ?? 0.5,
          blendFalloff: overlay.BlendFalloff ?? 0.5,
        }
      }),
      tiling: x.SplatTiling ?? 5,
      uvMixMult: x.UVMIXMult ?? 0.33,
      uvMixStart: x.UVMIXStart ?? 5,
      uvMixDist: x.UVMIXDist ?? 100,
    })),
  }
}

/**
 * Everything the map viewer asks of the Rust client's files, whichever engine they are made for:
 * prefab → template, level scene → template, and mesh / material / texture decoding by key.
 */
export abstract class AssetLibrary {
  abstract readonly db: AssetSource
  abstract readonly info: LibraryInfo
  private readonly templates = new Map<string, Promise<TemplateData | null>>()

  /** The root Transform of a prefab and the file it is stored in. */
  abstract prefabRoot(path: string): Promise<{ file: AssetFile; root: AssetObject } | null>
  /** A mesh the way it was made. */
  protected abstract plainMesh(key: AssetKey): Promise<MeshData | null>
  /** A material the way the game has it. */
  protected abstract storedMaterial(key: AssetKey): Promise<MaterialData | null>
  abstract texture(key: AssetKey, maxSize: number): Promise<TextureData | null>
  /** "Assets/…/x.asset" → key. Only Unity needs to be told which bundle holds it. */
  abstract containerAsset(bundleName: string, assetPath: string): Promise<AssetKey | null>
  /** The GameObjects of the game's items, and maybe other assets among them. */
  abstract itemAssets(): Promise<AssetKey[]>
  /** The game's lists of what skins replace, one for each item that can have some. */
  protected abstract skinnableAssets(): Promise<AssetKey[]>
  /** The clips of these names in an animation file, by name. */
  abstract clips(path: string, names: string[]): Promise<Map<string, ClipData>>
  /** The clips in a file, by their names. */
  protected abstract clipsIn(path: string): Promise<{ name: string; key: AssetKey }[]>
  abstract clipName(key: AssetKey): Promise<string>
  abstract clip(key: AssetKey): Promise<ClipData | null>
  abstract soundOf(key: AssetKey): Promise<Sound | null>
  /** The path of everything there is, by what it is. */
  abstract catalog(): Promise<Catalog>
  abstract materialKey(path: string): Promise<AssetKey | null>
  abstract sound(path: string): Promise<Sound | null>
  abstract font(path: string): Promise<FontData | null>
  protected abstract findTexture(path: string, maxSize: number): Promise<FoundTexture | null>
  protected abstract levelFile(name: string): Promise<AssetFile | null>
  /** The prefab a GameObjectRef leads to. `from` is the prefab that has it. */
  protected abstract prefabOfGuid(guid: string, from: string): Promise<string | undefined>
  /** The same for any prefab of the game, also those without looks. */
  protected abstract prefabNamed(guid: string): Promise<string | undefined>
  /** An object to look into. */
  protected findObject(key: AssetKey): Promise<ResolvedAsset | null> {
    return this.db.resolveKey(key)
  }

  /** The objects in the file of an asset, other than the game objects of a model. */
  protected abstract assetObjects(lower: string): Promise<ResolvedAsset[]>
  /** The path of any asset by its GUID. */
  protected abstract pathOfGuid(guid: string): Promise<string | undefined>
  /** A picture by its GUID, whole. */
  protected abstract pictureOfGuid(guid: string): Promise<TextureData | null>
  /** The files with the procedural map's mesh generators and with its FoliageSpawn components. */
  protected abstract proceduralFiles(): Promise<{ scene: AssetFile | null; foliage: AssetFile | null }>

  /** What an interface draws, cut out of whatever it is stored in. */
  protected abstract interfaceSprite(found: ResolvedAsset): Promise<InterfaceSprite | null>
  /** The path of a file by an object in it. Empty when it has none. */
  protected abstract pathOf(found: ResolvedAsset): Promise<string>

  /** A material, which doesn't glow if its key says so. */
  async material(key: AssetKey): Promise<MaterialData | null> {
    const stored = plainMaterial(key)
    const material = await this.storedMaterial(stored)
    return material && stored !== key ? dimmed(material) : material
  }

  /** A mesh, in the pose its key asks for. */
  async mesh(key: AssetKey): Promise<MeshData | null> {
    const asked = poseOf(key)
    const mesh = await this.plainMesh(asked.key)
    return asked.pose ? poseMesh(mesh, asked.pose) : mesh
  }

  /**
   * A prefab's render items, relative to its root, with GUID-referenced visual prefabs merged in.
   * Null when the prefab isn't in any asset scene. With `withSkinned` what follows a skeleton keeps
   * it, to be moved; otherwise it comes the way it stands.
   */
  prefab(path: string, withSkinned = false, depth = 0): Promise<TemplateData | null> {
    const lower = path.toLowerCase()
    const key = withSkinned ? `${lower}|skinned` : lower
    let pending = this.templates.get(key)
    if (!pending) {
      pending = this.loadPrefab(lower, withSkinned, depth)
      this.templates.set(key, pending)
    }
    return pending
  }

  private async loadPrefab(lower: string, withSkinned: boolean, depth: number): Promise<TemplateData | null> {
    const template = await this.extractPrefab(lower, withSkinned)
    if (!template || template.refs.length === 0 || depth >= 2) {
      return template
    }
    const nested: Nested[] = []
    for (const { guid, matrix } of template.refs) {
      const path = await this.prefabOfGuid(guid, lower)
      const found = path && path !== splitState(lower).path ? await this.prefab(path, withSkinned, depth + 1) : null
      if (found) nested.push({ template: found, matrix })
    }
    return joined(template, nested)
  }

  /** Every item that can have skins. */
  async skinnables(): Promise<Skinnable[]> {
    const out: Skinnable[] = []
    for (const key of await this.skinnableAssets()) {
      const found = await this.db.resolveKey(key)
      const data = found?.info.classID === CLASS_MONOBEHAVIOUR && (await found.file.read(found.info).catch(() => null))
      if (!data || !data.Name || !Array.isArray(data.Groups)) {
        continue
      }
      const materials = await Promise.all(data.Groups.map((x: any) => this.db.resolve(found.file, x.Material)))
      out.push({ itemType: data.Name, materials: materials.map((x) => x && assetKey(x.file, x.info.pathID)), prefab: String(data.EntityPrefabName ?? '').toLowerCase() })
    }
    return out
  }

  /** A skin that comes with the game, by its workshop number. Only Unity's files have all of it. */
  async skin(_id: string): Promise<Skin | null> {
    return null
  }

  /** A picture by its path, no larger than `maxSize` where it has smaller levels. */
  async picture(path: string, maxSize: number): Promise<Picture | null> {
    return pictureOf(await this.findTexture(path, maxSize))
  }

  /** The picture of an item. Rust's own client has these as files next to its bundles, so only Ferrite's are read here. */
  async itemIcon(_shortName: string): Promise<Picture | null> {
    return null
  }

  /** What a prefab emits and plays by itself. `isPart`: only the particles of one that is something else besides, as they are when it is placed. */
  async effect(path: string, isPart = false): Promise<EffectData | null> {
    if (isPart) {
      const emitters = (await this.prefab(path))?.emitters
      const place = emitters && (await this.prefabRoot(splitState(path.toLowerCase()).path))
      return place ? readEmitters(this.db, place.file, emitters) : null
    }
    const found = path.toLowerCase().endsWith('.prefab') ? await this.prefabRoot(path.toLowerCase()) : null
    return found && readEffect(this.db, found.file, found.root)
  }

  /** What a prefab's animators can play, or the clips in a file. */
  async animations(path: string): Promise<AnimationInfo[]> {
    const lower = path.toLowerCase()
    if (!lower.endsWith('.prefab')) {
      return (await this.clipsIn(lower)).map((x) => ({ ...x, below: '' }))
    }
    const found = await this.prefabRoot(lower)
    const clips = found ? await readAnimators(this.db, found.file, found.root) : []
    const named = await Promise.all(clips.map(async (x) => ({ ...x, name: await this.clipName(x.key) })))
    // Some animators still name clips the game no longer comes with.
    return named.filter((x) => x.name)
  }

  /** How an animal moves. Null for what has no animator of its own. */
  async gait(path: string): Promise<Gait | null> {
    const found = await this.prefabRoot(splitState(path.toLowerCase()).path)
    return found && readGait(this.db, found.file, found.root)
  }

  /** How people sit on something. Null for what nobody can get on. */
  async mount(path: string): Promise<Mount | null> {
    const found = await this.prefabRoot(path.toLowerCase())
    return found && readMount(found.file, found.root)
  }

  /** What a skin of a building block has under conditions. Null for what isn't one. */
  async skinParts(path: string): Promise<SkinParts | null> {
    const found = await this.prefabRoot(path.toLowerCase())
    return found && readSkinParts(this.db, found.file, found.root, (guid) => this.prefabNamed(guid))
  }

  /** What the building plan puts down. */
  async blocks(): Promise<Block[]> {
    const { prefab: prefabs } = (await this.catalog()).paths
    return readBlocks({ db: this.db, prefabRoot: (path) => this.prefabRoot(path), pathOfGuid: (guid) => this.prefabNamed(guid), pathOf: (found) => this.pathOf(found), prefabs })
  }

  private colors: Promise<ColorSets> | null = null

  /** The colors that things can be painted in. */
  colorSets(): Promise<ColorSets> {
    this.colors ??= (async () => {
      const found = await this.assetAt(COLOR_SETS)
      return found ? readColorSets(found.file, found.info) : {}
    })()
    this.colors.catch(() => (this.colors = null))
    return this.colors
  }

  private itemSkins: Promise<{ file: AssetFile; paths: Map<string, string> } | null> | null = null

  /** A skin that is part of the game, like most wallpaper: which materials it has, and in place of which. Null for one from Steam's workshop. */
  async itemSkin(id: string): Promise<{ replaced: (AssetKey | null)[]; materials: (AssetKey | null)[] } | null> {
    this.itemSkins ??= (async () => {
      const found = await this.assetAt(ITEM_SKINS)
      return found && { file: found.file, paths: new Map<string, string>(((await found.file.read(found.info)).skins ?? []).map((x: any) => [String(x.id), x.name])) }
    })()
    this.itemSkins.catch(() => (this.itemSkins = null))
    const path = (await this.itemSkins)?.paths.get(id)
    const skin = path ? await this.assetAt(path) : null
    const { Skinnable: target, Materials: own = [] } = skin ? await skin.file.read(skin.info) : {}
    const skinnable = skin && target ? await this.db.resolve(skin.file, target) : null
    if (!skin || !skinnable) return null
    const keyOf = async (file: AssetFile, pointer: any) => {
      const found = await this.db.resolve(file, pointer)
      return found && assetKey(found.file, found.info.pathID)
    }
    const { Groups: groups = [] } = await skinnable.file.read(skinnable.info)
    return { replaced: await Promise.all(groups.map((x: any) => keyOf(skinnable.file, x.Material))), materials: await Promise.all(own.map((x: any) => keyOf(skin.file, x))) }
  }

  private async assetAt(path: string) {
    const key = await this.containerAsset(CONTENT_BUNDLE, path)
    return key ? this.db.resolveKey(key) : null
  }

  /** How a door, gate or hatch opens and closes. Null for what doesn't. */
  async door(path: string): Promise<DoorData | null> {
    const lower = path.toLowerCase()
    const clips = await this.animations(lower)
    const { open, close } = pickDoorClips(clips)
    const found = await this.prefabRoot(lower)
    if (!found) {
      return null
    }
    if (!open) {
      const clip = await readSlidingDoor(this.db, found.file, found.root)
      return clip && { below: '', open: { clip, sounds: [] }, close: { clip: backwards(clip), sounds: [] } }
    }
    const effects = await readDoorEffects(this.db, found.file, found.root)
    const sounds = new Map<string, EffectSound[]>()
    for (const [name, guid] of Object.entries(effects)) {
      const effect = await this.prefabOfGuid(guid, '')
      sounds.set(name.toLowerCase(), (effect && (await this.effect(effect).catch(() => null))?.sounds) || [])
    }
    const move = async (from: AnimationInfo | null, opens: boolean, opened: ClipData | null = null): Promise<DoorMove | null> => {
      const read = from && (await this.clip(from.key))
      if (!read) {
        return null
      }
      // Garage doors close with the clip they open with, and others have none for closing.
      const isBackwards = !!opened && endsOpen(read, opened)
      const clip = isBackwards ? backwards(read) : read
      const events = isBackwards ? [] : await this.clipEvents(from.key)
      // Several clips tell of the same moment more than once.
      const told = new Set<string>()
      const heard = events.flatMap(({ name, time }) => {
        const list = told.has(name) ? null : sounds.get(name.toLowerCase().replace(/^door/, ''))
        told.add(name)
        return list?.length ? [{ time, sounds: list }] : []
      })
      const first = sounds.get(opens ? 'openstart' : 'closestart')
      const last = sounds.get(opens ? 'openend' : 'closeend')
      const otherwise = [...(first?.length ? [{ time: 0, sounds: first }] : []), ...(last?.length ? [{ time: clip.duration, sounds: last }] : [])]
      return { clip, sounds: heard.length ? heard : otherwise }
    }
    const opening = await move(open, true)
    const closing = opening && ((await move(close, false, opening.clip)) ?? (await move(open, false, opening.clip)))
    return opening && closing && { below: open.below, open: opening, close: closing }
  }

  /** What a clip tells the game about, and when. */
  private async clipEvents(key: AssetKey): Promise<{ name: string; time: number }[]> {
    const found = await this.db.resolveKey(key)
    const data = found && (await found.file.read(found.info).catch(() => null))
    return (data?.m_Events ?? []).map((x: any) => ({ name: String(x.functionName), time: Number(x.time) }))
  }

  /** The first of these that a clip can move, if possible one with its textures on. Null when none of them has its bones. */
  async modelFor(clip: AssetKey, candidates: string[]): Promise<string | null> {
    const data = await this.clip(clip)
    if (!data?.tracks.length) {
      return null
    }
    let best = { path: null as string | null, part: 0.3 }
    for (const path of candidates) {
      const template = await this.prefab(path, true).catch(() => null)
      if (!template?.nodes || !movesAny(template.nodes, template.items, data) || !pointsAlike(template.nodes, data)) {
        continue
      }
      const part = fitClip(pathsOfRig(template.nodes), data).tracks / data.tracks.length
      // The likeliest come first, and clothes for a whole body still leave out its fingers.
      if (part >= 0.5 && (await this.isTextured(template))) {
        return path
      }
      if (part > best.part) {
        best = { path, part }
      }
    }
    return best.path
  }

  /** The files that animals were imported from have the shape, but often none of the looks. */
  private async isTextured({ items }: TemplateData): Promise<boolean> {
    const keys = [...new Set(items.flatMap((x) => x.materials))]
    const materials = await Promise.all(keys.map((x) => (x ? this.material(x).catch(() => null) : null)))
    return materials.filter((x) => x && Object.keys(x.textures).length).length * 2 >= keys.length
  }

  /** The paths of all prefabs a server can spawn, from the list the game itself goes by. */
  async entities(): Promise<string[]> {
    const key = await this.containerAsset(CONTENT_BUNDLE, MANIFEST)
    const found = key && (await this.db.resolveKey(key))
    const { entities = [] } = found ? await found.file.read(found.info) : {}
    return entities.map((x: string) => x.toLowerCase())
  }

  /** What a prefab is, by the scripts on its root object. */
  async prefabFacts(path: string): Promise<PrefabFacts | null> {
    const found = await this.prefabRoot(path.toLowerCase())
    if (!found) {
      return null
    }
    const transform = await found.file.read(found.root)
    const owner = await this.db.resolve(found.file, transform.m_GameObject)
    const facts: PrefabFacts = { scripts: [], entity: null, isEffect: false }
    let entity: { file: AssetFile; data: any } | null = null
    let upkeep: any = null
    if (found.root.classID === CLASS_RECTTRANSFORM) {
      facts.interface = 'all'
    } else if ((await this.canvasesIn(found.file)).has(found.root.pathID)) {
      facts.interface = 'part'
    }
    for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
      const script = await this.db.resolve(owner!.file, component)
      if (script?.info.classID !== CLASS_MONOBEHAVIOUR) {
        continue
      }
      const name = (await this.db.scriptName(script.file, script.info)).split('.').pop()!
      if (!name) {
        continue
      }
      facts.scripts.push(name)
      facts.isEffect ||= name === 'EffectRecycle'
      const data = await script.file.read(script.info)
      // A field of BaseNetworkable, which everything a server spawns is made from.
      if (!facts.entity && 'enableSaving' in data) {
        facts.entity = name
        facts.sendsSize = !!data.networkEntityScale
        // Rocks with ore have a health too, but nothing to repair.
        if ('startHealth' in data && 'repair' in data) facts.health = data.startHealth
        facts.takesLock = !!data.canTakeLock || !!data.isLockable
        facts.opens = 'canHandOpen' in data
        facts.isPickedUp = !!data.pickup?.enabled
        entity = { file: script.file, data }
      }
      if (name === 'Upkeep') upkeep = data
      if (Array.isArray(data.inputs) && Array.isArray(data.outputs)) {
        facts.inputs = data.inputs.map(readSocket)
        facts.outputs = data.outputs.map(readSocket)
      }
      // Signs have a list, frames for photos just one.
      const sources = Array.isArray(data.paintableSources) ? data.paintableSources : data.PaintableSource ? [data.PaintableSource] : []
      const source = sources.length ? await this.db.resolve(script.file, sources[0]) : null
      const { texWidth: width, texHeight: height, replacementTextureName: slot } = source ? await source.file.read(source.info) : {}
      // A pumpkin takes a picture for where to carve.
      if (width > 0 && height > 0 && /Decal/.test(slot)) {
        facts.pictures = { width, height, count: sources.length }
      }
    }
    if (entity && upkeep) facts.upkeep = await readUpkeep(this.db, entity.file, upkeep, entity.data)
    return facts
  }

  private componentReader: ComponentReader | null = null

  private get components() {
    this.componentReader ??= new ComponentReader({ db: this.db, find: (x) => this.findObject(x), pathOf: (x) => this.pathOf(x), pathOfGuid: (x) => this.pathOfGuid(x) })
    return this.componentReader
  }

  /** The object of a prefab itself, to look through what is in it. */
  async prefabObject(path: string) {
    const found = await this.prefabRoot(path.toLowerCase())
    return found && this.components.root(found.file, found.root)
  }

  objectsIn(key: AssetKey, from: number) {
    return this.components.objectsIn(key, from)
  }

  componentsOf(key: AssetKey) {
    return this.components.componentsOf(key)
  }

  /** What is in an asset that isn't a prefab, what it is about first. */
  async objectsAt(path: string) {
    return this.components.describe(await this.assetObjects(path.toLowerCase()))
  }

  fieldsOf(key: AssetKey) {
    return this.components.fields(key)
  }

  /** What the game itself puts in a crate or sells at a machine. */
  async stock(path: string): Promise<Stock | null> {
    const found = await this.prefabRoot(path.toLowerCase())
    const owner = found && (await this.db.resolve(found.file, (await found.file.read(found.root)).m_GameObject))
    for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
      const script = await this.db.resolve(owner!.file, component)
      if (script?.info.classID !== CLASS_MONOBEHAVIOUR) continue
      const stock = await readStock(this.db, script.file, await script.file.read(script.info))
      if (stock) return stock
    }
    return null
  }

  private readonly canvases = new Map<string, ReturnType<typeof findCanvases>>()
  private interfaces: InterfaceReader | null = null

  private canvasesIn(file: AssetFile) {
    let pending = this.canvases.get(file.name)
    if (!pending) {
      pending = findCanvases(file)
      this.canvases.set(file.name, pending)
    }
    return pending
  }

  /** What a prefab shows on the screen, or on a screen of its own. Null when it has nothing like that. */
  async interface(path: string): Promise<InterfaceData | null> {
    const found = await this.prefabRoot(path.toLowerCase())
    const tops = !found ? [] : found.root.classID === CLASS_RECTTRANSFORM ? [found.root] : ((await this.canvasesIn(found.file)).get(found.root.pathID) ?? [])
    this.interfaces ??= new InterfaceReader({
      db: this.db,
      sprite: (x) => this.interfaceSprite(x),
      pathOf: (x) => this.pathOf(x),
      fontPaths: async () => (await this.catalog()).paths.font.filter((x) => x.endsWith('.asset')),
    })
    return tops.length ? this.interfaces.read(found!.file, tops) : null
  }

  /** The prefabs a monument, or anything else, was put together from. */
  async parts(path: string): Promise<PrefabParts> {
    const { prefab } = (await this.catalog()).paths
    return findParts({ db: this.db, paths: prefab, prefabRoot: (x) => this.prefabRoot(x), prefab: (x, withSkinned) => this.prefab(x, withSkinned) }, path.toLowerCase())
  }

  async zones(path: string, isWhole = false): Promise<Zone[]> {
    const lower = path.toLowerCase()
    const found = await this.prefabRoot(lower)
    return found ? readZones(this.db, found.file, found.root, lower, { isWhole }) : []
  }

  ambience() {
    return readAmbience(this.db, (path) => this.prefabRoot(path))
  }

  climate() {
    return readClimate(this.db, (path) => this.prefabRoot(path))
  }

  footsteps(shoes: string) {
    return readFootsteps(this.db, (path) => this.prefabRoot(path), shoes)
  }

  /** The server tells players where its entities are, but only of a few how large they are. */
  async fixedSize(paths: string[]) {
    const fixed: string[] = []
    for (const path of paths) {
      const facts = await this.prefabFacts(path).catch(() => null)
      if (facts?.entity && !facts.sendsSize) {
        fixed.push(path)
      }
    }
    return fixed
  }

  private async extractPrefab(lower: string, withSkinned: boolean): Promise<TemplateData | null> {
    const { path, flags, damage } = splitState(lower)
    const found = await this.prefabRoot(path)
    const switches = found && flags !== null ? await this.switchesOf(path) : null
    const state = switches ? await stateOf(found!.file, switches, flags!, damage) : undefined
    // Ferrite leaves out the plain material models come with. Someone looking at one still wants to see its shape.
    const withBare = withSkinned && !path.endsWith('.prefab')
    return found ? extractHierarchy(this.db, found.file, [found.root], path, { keepRootTransform: false, withSkinned, withBare, playing: this.playingIn(found.file), state }) : null
  }

  private playingIn(file: AssetFile) {
    return (animator: any, told?: Map<string, number>) => readPlaying(this.db, file, animator, (key) => this.clip(key), told).catch(() => null)
  }

  private readonly switches = new Map<string, Promise<Switches | null>>()

  private switchesOf(path: string) {
    let pending = this.switches.get(path)
    if (!pending) {
      pending = this.prefabRoot(path).then((found) => found && readSwitches(this.db, found.file, found.root))
      this.switches.set(path, pending)
      // A read that failed isn't the last one.
      pending.catch(() => this.switches.delete(path))
    }
    return pending
  }

  /** What the state of an entity changes about what its prefab looks like. Null when nothing does. */
  async entityLooks(path: string): Promise<EntityLooks | null> {
    const switches = await this.switchesOf(path.toLowerCase())
    return switches && looksOf(switches)
  }

  /** A hand-built level (e.g. a test island), already in world space. */
  async level(name: string): Promise<TemplateData | null> {
    const file = await this.levelFile(name)
    if (!file) {
      return null
    }
    const roots = await sceneRoots(file)
    return extractHierarchy(this.db, file, [...roots.values()], name, { keepRootTransform: true, skipRootNames: LEVEL_SKIP_ROOTS, playing: this.playingIn(file) })
  }

  /** The procedural map scene's road / rail mesh generators, foliage grid and foliage placements. */
  procedural(): Promise<ProceduralAssets> {
    this.proceduralAssets ??= this.readProcedural()
    return this.proceduralAssets
  }

  private proceduralAssets: Promise<ProceduralAssets> | null = null
  private rules: Promise<WorldRules> | null = null
  private ruleSource: Promise<RuleSource> | null = null

  /** The settings of the game's own map generator. */
  worldRules(): Promise<WorldRules> {
    this.rules ??= (async () => {
      const { scene } = await this.proceduralFiles()
      if (!scene) {
        throw new Error('This Rust folder has no settings for making maps in it.')
      }
      return readWorldRules(await this.forRules(), scene)
    })()
    this.rules.catch(() => (this.rules = null))
    return this.rules
  }

  /** The land that comes with a monument. */
  async stamp(path: string): Promise<PrefabStamp | null> {
    return readStamp(await this.forRules(), path.toLowerCase())
  }

  /** Lists what all stamps are found with: the prefabs, and the pictures by their GUIDs. */
  async prepareStamps() {
    // No picture has this one, but looking for it takes the whole list.
    await (await this.forRules()).pictureOf('')
  }

  /** What the scripts of a prefab say about where it stands. */
  async placed(path: string): Promise<PlacedPrefab | null> {
    return readPlaced(await this.forRules(), path.toLowerCase())
  }

  async spawnRules(): Promise<SpawnRule[]> {
    return readSpawnRules(await this.forRules())
  }

  /** Ore, barrels, junk piles and whatever else a server spreads over the land. */
  async spread(): Promise<GrowthRule[]> {
    return readSpread(await this.forRules())
  }

  async growth(): Promise<GrowthRule[]> {
    return readGrowth(await this.forRules())
  }

  private forRules() {
    this.ruleSource ??= (async () => ({
      db: this.db,
      paths: (await this.catalog()).paths.prefab.map((x) => x.toLowerCase()),
      prefabRoot: (path: string) => this.prefabRoot(path),
      pictureOf: (guid: string) => this.pictureOfGuid(guid),
      prefabOf: (guid: string) => this.prefabNamed(guid),
    }))()
    return this.ruleSource
  }

  private async readProcedural(): Promise<ProceduralAssets> {
    const out: ProceduralAssets = { roads: null, rails: null, foliage: [], foliageCellSize: 20, terrain: null }
    const key = async (file: AssetFile, pptr: any) => {
      const resolved = await this.db.resolve(file, pptr)
      return resolved ? assetKey(resolved.file, resolved.info.pathID) : null
    }
    const keys = async (file: AssetFile, list: any[] | undefined) => (await Promise.all((list ?? []).map((p) => key(file, p)))).filter((k): k is string => !!k)
    const { scene, foliage } = await this.proceduralFiles()
    if (scene) {
      for (const info of scene.objectsOfClass(CLASS_MONOBEHAVIOUR)) {
        const script = await this.db.scriptName(scene, info)
        if (script === 'GenerateRoadMeshes') {
          const data = await scene.read(info)
          const meshes = await keys(scene, data.RoadMeshes?.length ? data.RoadMeshes : [data.RoadMesh])
          out.roads = { meshes, material: await key(scene, data.RoadMaterial), ringMaterial: await key(scene, data.RoadRingMaterial) }
        } else if (script === 'GenerateRailMeshes') {
          const data = await scene.read(info)
          const meshes = await keys(scene, data.RailMeshes?.length ? data.RailMeshes : [data.RailMesh])
          out.rails = { meshes, material: await key(scene, data.RailMaterial), ringMaterial: null }
        } else if (script === 'FoliageGrid') {
          const data = await scene.read(info)
          if (data.CellSize > 0) {
            out.foliageCellSize = data.CellSize
          }
        } else if (script === 'TerrainMeta' || script === 'TerrainGenerator') {
          const data = await scene.read(info)
          const config = await this.db.resolve(scene, data.config ?? data.Config)
          out.terrain ??= config ? readTerrain(await config.file.read(config.info)) : null
        }
      }
    }
    if (foliage) {
      for (const info of foliage.objectsOfClass(CLASS_MONOBEHAVIOUR)) {
        if ((await this.db.scriptName(foliage, info)) !== 'FoliageSpawn') {
          continue
        }
        const spawn = await foliage.read(info)
        const resolved = await this.db.resolve(foliage, spawn.Placement)
        if (!resolved) {
          continue
        }
        const p = await resolved.file.read(resolved.info)
        const f = p.Filter ?? {}
        out.foliage.push({
          name: p.m_Name ?? '',
          density: p.Density ?? 0,
          heightOffset: p.HeightOffset ?? 0,
          splat: f.SplatType ?? -1,
          biome: f.BiomeType ?? -1,
          topologyAny: f.TopologyAny ?? -1,
          topologyAll: f.TopologyAll ?? 0,
          topologyNot: f.TopologyNot ?? 0,
          cutoff: p.FilterCutoff ?? 0.5,
          fade: p.FilterFade ?? 0.1,
          filterScaling: p.FilterScaling ?? 1,
          randomScaling: p.RandomScaling ?? 0.2,
          rangeMin: p.Range?.x ?? 0,
          rangeMax: p.Range?.y ?? 1,
          rangeFade: p.RangeFade ?? 0.1,
          distanceDensity: p.DistanceDensity ?? 0,
          distanceScaling: p.DistanceScaling ?? 2,
          material: await key(resolved.file, p.material),
          meshes: [await key(resolved.file, p.mesh0), await key(resolved.file, p.mesh1), await key(resolved.file, p.mesh2)],
        })
      }
    }
    return out
  }

  /** The terrain's albedo / normal Texture2DArrays, the largest LOD that fits `maxSize`. */
  async terrainTextures(bundleName: string, albedoPaths: string[], normalPaths: string[], maxSize: number): Promise<TerrainTextureSet> {
    const load = async (paths: string[]) => {
      for (const path of paths) {
        const key = await this.containerAsset(bundleName, path)
        if (key) {
          const texture = await this.texture(key, maxSize)
          if (texture) {
            return texture
          }
        }
      }
      return null
    }
    return { albedo: await load(albedoPaths), normal: await load(normalPaths) }
  }
}

export function pictureOf(found: FoundTexture | null): Picture | null {
  if (!found) {
    return null
  }
  const { format, width, height, mips, fullWidth, fullHeight } = found.texture
  // Of an array of pictures only the first.
  return { pixels: mips[0].subarray(0, mipByteSize(format, width, height)), format, width, height, fullWidth, fullHeight, border: found.border }
}

export type { MaterialData, MeshData, TemplateData, TextureData }
