import type { PrefabParts } from './parts'
import type { Stock } from './stock'
import type { Zone } from './zones'
import type { AmbientLayer } from './ambience'
import type { ColorSets } from './building/colors'
import type { Block } from './building/blocks'
import type { SkinParts } from './building/skin-parts'
import type { Climate } from './climate'
import type { Field, Inspected, PrefabObject, PrefabObjects } from './components'
import type { Footsteps } from './footsteps'
import type { AnimationInfo } from './animations'
import type { DoorData } from './door'
import type { Catalog, Picture, PrefabFacts, Sound } from './catalog'
import type { EffectData } from './effect'
import type { EntityLooks } from './entity-state'
import type { FontData } from './font'
import type { InterfaceData } from './interface'
import type { FigureData, FigureRequest, Garment } from './figure'
import type { Gait } from './gait'
import type { Mount } from './mounts'
import type { HeldData } from './held'
import type { LibraryInfo, ProceduralAssets, TerrainTextureSet } from './library'
import type { GameSkin, Skin } from './skin'
import type { ClipData } from './unity/clip'
import type { MaterialData } from './unity/material'
import type { MeshData } from './unity/mesh'
import type { TemplateData } from './unity/scene-extract'
import type { TextureData } from './unity/texture'
import type { GrowthRule, SpawnRule } from './spawn-rules'
import type { PlacedPrefab, PrefabStamp, WorldRules } from './world-rules'
import type { MergeRequest, MergeResult } from './render/static-merge'

/** A game file handed to the worker: its path relative to the Bundles (or Ferrite's content) folder, and the File itself. */
export interface BundleFile {
  path: string
  file: File
}

/**
 * Where a Ferrite client's many small files are. A folder is only looked into for the files that get used;
 * browsers without folder access hand over the files themselves.
 */
export type ContentFolder = FileSystemDirectoryHandle | BundleFile[]

export type AssetRequest =
  | { type: 'open'; files: BundleFile[]; store?: ContentFolder }
  | { type: 'prefab'; path: string; withSkinned?: boolean }
  | { type: 'skin'; skin: Skin }
  | { type: 'skinTypes'; path: string }
  | { type: 'gameSkin'; skinId: string }
  | { type: 'level'; name: string }
  | { type: 'mesh'; key: string }
  | { type: 'material'; key: string }
  | { type: 'texture'; key: string; maxSize: number }
  | { type: 'terrainTextures'; bundle: string; albedo: string[]; normal: string[]; maxSize: number }
  | { type: 'procedural' }
  | { type: 'figure'; request: FigureRequest }
  | { type: 'held'; shortName: string }
  | { type: 'moves' }
  | { type: 'wardrobe' }
  | { type: 'placedNames' }
  | { type: 'merge'; request: MergeRequest }
  | { type: 'catalog' }
  | { type: 'picture'; path: string; maxSize: number }
  | { type: 'itemIcon'; shortName: string }
  | { type: 'materialKey'; path: string }
  | { type: 'sound'; path: string }
  | { type: 'font'; path: string }
  | { type: 'entities' }
  | { type: 'prefabFacts'; path: string }
  | { type: 'prefabObject'; path: string }
  | { type: 'objectsIn'; key: string; from: number }
  | { type: 'componentsOf'; key: string }
  | { type: 'objectsAt'; path: string }
  | { type: 'fieldsOf'; key: string }
  | { type: 'stock'; path: string }
  | { type: 'interface'; path: string }
  | { type: 'fixedSize'; paths: string[] }
  | { type: 'ambience' }
  | { type: 'climate' }
  | { type: 'footsteps'; shoes: string }
  | { type: 'zones'; path: string; isWhole?: boolean }
  | { type: 'parts'; path: string }
  | { type: 'worldRules' }
  | { type: 'stamp'; path: string }
  | { type: 'prepareStamps' }
  | { type: 'placed'; path: string }
  | { type: 'spawnRules' }
  | { type: 'growth' }
  | { type: 'spread' }
  | { type: 'effect'; path: string; isPart?: boolean }
  | { type: 'door'; path: string }
  | { type: 'skinParts'; path: string }
  | { type: 'entityLooks'; path: string }
  | { type: 'blocks' }
  | { type: 'colorSets' }
  | { type: 'gait'; path: string }
  | { type: 'mount'; path: string }
  | { type: 'animations'; path: string }
  | { type: 'clip'; key: string }
  | { type: 'soundOf'; key: string }
  | { type: 'modelFor'; clip: string; candidates: string[] }

export interface AssetResults {
  open: LibraryInfo
  prefab: TemplateData | null
  skin: null
  skinTypes: string[]
  gameSkin: GameSkin | null
  level: TemplateData | null
  mesh: MeshData | null
  material: MaterialData | null
  texture: TextureData | null
  terrainTextures: TerrainTextureSet
  procedural: ProceduralAssets
  figure: FigureData
  held: HeldData | null
  moves: Record<string, ClipData>
  wardrobe: Garment[]
  placedNames: Record<string, string>
  merge: MergeResult
  catalog: Catalog
  picture: Picture | null
  itemIcon: Picture | null
  materialKey: string | null
  sound: Sound | null
  font: FontData | null
  entities: string[]
  prefabFacts: PrefabFacts | null
  prefabObject: PrefabObject | null
  objectsIn: PrefabObjects
  componentsOf: Inspected[]
  objectsAt: Inspected[]
  fieldsOf: Field[] | null
  skinParts: SkinParts | null
  entityLooks: EntityLooks | null
  blocks: Block[]
  colorSets: ColorSets
  stock: Stock | null
  interface: InterfaceData | null
  fixedSize: string[]
  ambience: AmbientLayer[]
  climate: Climate
  footsteps: Footsteps
  zones: Zone[]
  parts: PrefabParts
  worldRules: WorldRules
  stamp: PrefabStamp | null
  prepareStamps: null
  placed: PlacedPrefab | null
  spawnRules: SpawnRule[]
  growth: GrowthRule[]
  spread: GrowthRule[]
  effect: EffectData | null
  door: DoorData | null
  gait: Gait | null
  mount: Mount | null
  animations: AnimationInfo[]
  clip: ClipData | null
  soundOf: Sound | null
  modelFor: string | null
}

export type AssetMessage = { id: number } & AssetRequest

export type AssetReply =
  | { id: number; kind: 'result'; result: unknown }
  | { id: number; kind: 'error'; error: string }
  | { id: number; kind: 'progress'; done: number; total: number }
