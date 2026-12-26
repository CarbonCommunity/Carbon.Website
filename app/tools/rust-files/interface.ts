import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from './asset-source'
import { type AssetKey, assetKey } from './unity/asset-database'
import type { PPtr } from './unity/serialized-file'

export type Pair = [x: number, y: number]
/** Left, bottom, right, top. */
export type Sides = [left: number, bottom: number, right: number, top: number]
/** Red to alpha, the way colors are written: not yet turned into light. */
export type Color = [r: number, g: number, b: number, a: number]

export interface InterfaceSprite {
  texture: AssetKey
  /** The part of the texture it is, 0 to 1 from the bottom left. */
  part: Sides
  /** In pixels, whatever the texture was scaled to. */
  size: Pair
  border: Sides
  pixelsPerUnit: number
  path: string
}

export interface InterfaceImage {
  kind: 'image'
  color: Color
  /** In the list of sprites. -1 fills the rectangle with the color. */
  sprite: number
  /** 0 is stretched, 1 sliced, 2 tiled, 3 filled. */
  type: number
  isAspectKept: boolean
  /** Fills the rectangle and leaves out what sticks out. */
  isCover: boolean
  hasCenter: boolean
  /** How much smaller the edges of a sliced one are. */
  density: number
  /** Of a filled one. 0 goes from left to right, 1 up, 2 to 4 around by a quarter, a half and a whole turn. */
  fill: { method: number; amount: number; origin: number; isClockwise: boolean }
}

/** A texture as it is. */
export interface InterfacePicture {
  kind: 'picture'
  color: Color
  texture: AssetKey | null
  path: string
  /** Left, bottom, width, height. */
  part: [number, number, number, number]
}

export interface InterfaceText {
  kind: 'text'
  color: Color
  text: string
  /** In the list of fonts, -1 when there is none that can be read. */
  font: number
  size: number
  /** The smallest and largest it may get to fit. */
  fit: Pair | null
  isBold: boolean
  isItalic: boolean
  isUnderlined: boolean
  isStruck: boolean
  /** 1 is all capitals, -1 none. */
  letters: number
  /** 0 is left or top, 1 right or bottom. */
  align: Pair
  isWrapped: boolean
  /** Ends in dots where it runs out of room. */
  isCut: boolean
  hasTags: boolean
  /** Hundredths of its size. */
  characterSpacing: number
  lineSpacing: number
  margin: Sides
  /** Its rectangle gets as wide or high as the text, within these. */
  autoWidth: Pair | null
  autoHeight: Pair | null
}

export interface InterfaceBorder {
  kind: 'border'
  color: Color
  widths: Sides
}

export type InterfaceGraphic = InterfaceImage | InterfacePicture | InterfaceText | InterfaceBorder

export interface InterfaceShadow {
  color: Color
  offset: Pair
  isOutline: boolean
}

export interface InterfaceGradient {
  /** Top and bottom, or left and right. */
  from: Color
  to: Color
  isUpright: boolean
}

/** A length in pixels, or a part of what is around it. */
export interface FlexLength {
  value: number
  isPart: boolean
}

export interface FlexItem {
  basis: FlexLength | null
  grow: number
  shrink: number
  /** 0 start, 1 end, 2 center, 3 stretched. Null does what the others do. */
  align: number | null
  min: [x: FlexLength | null, y: FlexLength | null]
  max: [x: FlexLength | null, y: FlexLength | null]
  preferred: [x: number | null, y: number | null]
  /** It isn't placed by what is around it. */
  isAbsolute: boolean
}

export interface FlexBox {
  kind: 'line' | 'columns'
  isAutoSized: [boolean, boolean]
  padding: Sides
  /** Row, reversed row, column, reversed column. */
  direction: number
  justify: number
  align: number
  gap: Pair
  /** Null has as many as fit. */
  columns: number | null
  columnWidth: number
}

/** Unity's own layouts, and the older one of Rust's. */
export type InterfaceLayout =
  | { kind: 'row' | 'column'; padding: Sides; align: Pair; spacing: number; controls: Pair; expands: Pair; scales: Pair; isReversed: boolean }
  | { kind: 'grid'; padding: Sides; align: Pair; cell: Pair; spacing: Pair; corner: number; axis: number; constraint: number; count: number }
  | { kind: 'stack'; padding: Sides; edge: number; spacing: number; isReversed: boolean; isFilled: boolean; isResized: Pair; skips: number[] }

export interface InterfaceNode {
  name: string
  /** The node it is in, which comes before it. -1 for the first of each canvas. */
  parent: number
  isActive: boolean
  anchorMin: Pair
  anchorMax: Pair
  position: Pair
  size: Pair
  pivot: Pair
  scale: Pair
  /** Radians, against the clock. */
  turn: number
  /** Of a group, for all that is in it. */
  alpha?: number
  /** The rest of its parents' transparency doesn't count. */
  isAlphaOwn?: boolean
  /** The size a screen has for it, and which side decides: 0 the width, 1 the height, null whichever leaves more room. */
  screen?: { size: Pair; match: number | null }
  isCanvas?: boolean
  isCanvasOff?: boolean
  /** Nothing in it is seen outside of it, but for these paddings. */
  clip?: Sides
  /** Nothing in it is seen outside of what its picture covers. */
  mask?: { isShown: boolean }
  graphic?: InterfaceGraphic
  shadows?: InterfaceShadow[]
  gradient?: InterfaceGradient
  flex?: FlexItem
  box?: FlexBox
  layout?: InterfaceLayout
  /** What it asks of a layout: smallest, preferred and how much of the rest. Less than 0 is up to what it shows. */
  asks?: { min: Pair; preferred: Pair; flexible: Pair; isIgnored: boolean }
  /** Gets as large as what is in it: 1 the smallest it can be, 2 what it would like. */
  fits?: Pair
  aspect?: { mode: number; ratio: number }
  scripts: string[]
}

export interface InterfaceData {
  nodes: InterfaceNode[]
  sprites: InterfaceSprite[]
  /** Paths. */
  fonts: string[]
}

/** What the reader needs besides objects. */
export interface InterfaceSource {
  db: AssetSource
  sprite(found: ResolvedAsset): Promise<InterfaceSprite | null>
  pathOf(found: ResolvedAsset): Promise<string>
  /** Those that are pictures of their letters. */
  fontPaths(): Promise<string[]>
}

const CLASS_GAMEOBJECT = 1
const CLASS_TRANSFORM = 4
const CLASS_TEXTURE = 28
const CLASS_MONOBEHAVIOUR = 114
const CLASS_CANVAS = 223
export const CLASS_RECTTRANSFORM = 224
const CLASS_CANVASGROUP = 225

const color = (c: any): Color => [c?.r ?? 1, c?.g ?? 1, c?.b ?? 1, c?.a ?? 1]
const times = (a: Color, b: Color, much = 1): Color => [a[0] * b[0] * much, a[1] * b[1] * much, a[2] * b[2] * much, a[3] * b[3] * much]
const pair = (v: any): Pair => [Number(v?.x ?? 0), Number(v?.y ?? 0)]
const flags = (x: unknown, y: unknown): Pair => [Number(x) ? 1 : 0, Number(y) ? 1 : 0]
const padding = (p: any): Sides => [p?.m_Left ?? p?.left ?? 0, p?.m_Bottom ?? p?.bottom ?? 0, p?.m_Right ?? p?.right ?? 0, p?.m_Top ?? p?.top ?? 0]
const flexLength = (x: any): FlexLength | null => (Number(x?.HasValue) ? { value: x.Value, isPart: Number(x.Unit) === 1 } : null)
const valueOf = (x: any): number | null => (Number(x?.HasValue) ? Number(x.Value) : null)
/** Nine places, from the top left. */
const anchor = (at: number): Pair => [(at % 3) / 2, Math.floor(at / 3) / 2]
/** Text without a limit has infinity there, which comes as null from some files. */
const limits = (min: unknown, max: unknown): Pair => [Number(min ?? 0), Number.isFinite(Number(max ?? Infinity)) ? Number(max ?? Infinity) : Infinity]

/** The first RectTransform of each interface that is part of something else, by the root of that. */
export async function findCanvases(file: AssetFile): Promise<Map<bigint, AssetObject[]>> {
  const out = new Map<bigint, AssetObject[]>()
  for (const canvas of file.objectsOfClass(CLASS_CANVAS)) {
    const { m_GameObject } = await file.read(canvas)
    const owner = file.getObject(m_GameObject.m_PathID)
    const first = owner && (await file.read(owner)).m_Component?.[0]?.component
    let info = first && file.getObject(first.m_PathID)
    if (info?.classID !== CLASS_RECTTRANSFORM) {
      continue
    }
    let top = info
    while (true) {
      const { m_Father } = await file.read(info)
      const above = m_Father && m_Father.m_PathID !== 0n ? file.getObject(m_Father.m_PathID) : undefined
      if (!above) {
        break
      }
      info = above
      if (above.classID === CLASS_RECTTRANSFORM) {
        top = above
      }
    }
    const known = out.get(info.pathID) ?? []
    if (!known.some((x) => x.pathID === top.pathID)) {
      out.set(info.pathID, [...known, top])
    }
  }
  return out
}

/** Reads what interfaces are made of. One reader keeps what it found for the next. */
export class InterfaceReader {
  private readonly sprites = new Map<AssetKey, Promise<InterfaceSprite | null>>()
  private readonly fonts = new Map<AssetKey, Promise<string>>()
  private fontPaths: Promise<string[]> | null = null

  constructor(private readonly source: InterfaceSource) {}

  async read(file: AssetFile, tops: AssetObject[]): Promise<InterfaceData> {
    const { db } = this.source
    const data: InterfaceData = { nodes: [], sprites: [], fonts: [] }
    const { nodes } = data
    /** The node each object is on, for those that point at each other. */
    const owners = new Map<bigint, number>()
    const later: (() => void)[] = []
    const numbered = <T>(list: T[], item: T) => {
      const at = list.indexOf(item)
      return at >= 0 ? at : list.push(item) - 1
    }
    const nodeOf = (pointer: PPtr | null | undefined) => (pointer && pointer.m_FileID === 0 ? nodes[owners.get(pointer.m_PathID) ?? -1] : undefined)

    const spriteOf = async (pointer: PPtr | null | undefined) => {
      const found = await db.resolve(file, pointer)
      if (!found) {
        return null
      }
      const key = assetKey(found.file, found.info.pathID)
      let pending = this.sprites.get(key)
      if (!pending) {
        pending = this.source.sprite(found).catch(() => null)
        this.sprites.set(key, pending)
      }
      return pending
    }

    const fontOf = async (pointer: PPtr | null | undefined) => {
      const found = await db.resolve(file, pointer)
      const key = found ? assetKey(found.file, found.info.pathID) : ''
      let pending = this.fonts.get(key)
      if (!pending) {
        pending = this.findFont(found)
        this.fonts.set(key, pending)
      }
      const path = await pending
      return path ? numbered(data.fonts, path) : -1
    }

    const readScript = async (node: InterfaceNode, script: string, d: any) => {
      const isOn = !!Number(d.m_Enabled ?? 1)
      const name = script.slice(script.lastIndexOf('.') + 1)
      if (d.m_FontData) {
        if (isOn) node.graphic = { ...plainText(d), font: await fontOf(d.m_FontData.m_Font) }
      } else if ('m_fontAsset' in d) {
        if (isOn) node.graphic = { ...meshText(d), font: await fontOf(d.m_fontAsset) }
      } else if ('m_Sprite' in d && 'm_FillMethod' in d) {
        if (isOn) {
          const sprite = await spriteOf(d.m_Sprite)
          node.graphic = {
            kind: 'image',
            color: color(d.m_Color),
            sprite: sprite ? numbered(data.sprites, sprite) : -1,
            type: Number(d.m_Type),
            isAspectKept: !!Number(d.m_PreserveAspect),
            isCover: false,
            hasCenter: !!Number(d.m_FillCenter ?? 1),
            density: d.m_PixelsPerUnitMultiplier || 1,
            fill: { method: Number(d.m_FillMethod), amount: d.m_FillAmount, origin: Number(d.m_FillOrigin), isClockwise: !!Number(d.m_FillClockwise) },
          }
        }
      } else if (name === 'CoverImage') {
        const sprite = isOn && (await spriteOf(d._sprite))
        if (sprite) node.graphic = { kind: 'image', color: color(d.m_Color), sprite: numbered(data.sprites, sprite), type: 0, isAspectKept: false, isCover: true, hasCenter: true, density: 1, fill: { method: 0, amount: 1, origin: 0, isClockwise: true } }
      } else if ('m_Texture' in d && 'm_UVRect' in d) {
        if (isOn) {
          const found = await db.resolve(file, d.m_Texture)
          const isPicture = found?.info.classID === CLASS_TEXTURE
          const { x, y, width, height } = d.m_UVRect
          // What the game draws into while it runs is empty here.
          if (isPicture || !d.m_Texture || d.m_Texture.m_PathID === 0n) {
            node.graphic = { kind: 'picture', color: color(d.m_Color), texture: isPicture ? assetKey(found.file, found.info.pathID) : null, path: isPicture ? await this.source.pathOf(found) : '', part: [x, y, width, height] }
          }
        }
      } else if (name === 'UIBorder') {
        if (isOn) node.graphic ??= { kind: 'border', color: color(d.color), widths: [d.left, d.bottom, d.right, d.top] }
      } else if (name === 'RectMask2D') {
        const { x, y, z, w } = d.m_Padding ?? {}
        if (isOn) node.clip = [x ?? 0, y ?? 0, z ?? 0, w ?? 0]
      } else if (name === 'Mask') {
        if (isOn) node.mask = { isShown: !!Number(d.m_ShowMaskGraphic) }
      } else if (name === 'SoftMask') {
        if (isOn) node.mask ??= { isShown: true }
      } else if (name === 'Shadow' || name === 'Outline' || name === 'UIShadow') {
        // The newer one has a style: none, a shadow, two kinds of outlines.
        const style = name === 'UIShadow' ? Number(d.m_Style) : name === 'Outline' ? 2 : 1
        if (isOn && style) (node.shadows ??= []).push({ color: color(d.m_EffectColor), offset: pair(d.m_EffectDistance), isOutline: style > 1 })
      } else if (name === 'UIGradient') {
        const direction = Number(d.m_Direction)
        if (isOn && direction < 2) node.gradient = { from: color(d.m_Color1), to: color(d.m_Color2), isUpright: direction === 1 }
      } else if (name === 'CanvasScaler') {
        const isScaled = Number(d.m_UiScaleMode) === 1
        if (isOn) node.screen = { size: isScaled ? pair(d.m_ReferenceResolution) : [1280, 720], match: isScaled && !Number(d.m_ScreenMatchMode) ? d.m_MatchWidthOrHeight : null }
      } else if (name === 'LayoutElement') {
        if (isOn) node.asks = { min: [d.m_MinWidth, d.m_MinHeight], preferred: [d.m_PreferredWidth, d.m_PreferredHeight], flexible: [d.m_FlexibleWidth, d.m_FlexibleHeight], isIgnored: !!Number(d.m_IgnoreLayout) }
      } else if (name === 'ContentSizeFitter') {
        if (isOn) node.fits = [Number(d.m_HorizontalFit), Number(d.m_VerticalFit)]
      } else if (name === 'AspectRatioFitter') {
        if (isOn) node.aspect = { mode: Number(d.m_AspectMode), ratio: d.m_AspectRatio }
      } else if (name === 'HorizontalLayoutGroup' || name === 'VerticalLayoutGroup') {
        if (isOn) {
          node.layout = {
            kind: name === 'HorizontalLayoutGroup' ? 'row' : 'column',
            padding: padding(d.m_Padding),
            align: anchor(Number(d.m_ChildAlignment)),
            spacing: d.m_Spacing,
            controls: flags(d.m_ChildControlWidth, d.m_ChildControlHeight),
            expands: flags(d.m_ChildForceExpandWidth, d.m_ChildForceExpandHeight),
            scales: flags(d.m_ChildScaleWidth, d.m_ChildScaleHeight),
            isReversed: !!Number(d.m_ReverseArrangement ?? 0),
          }
        }
      } else if (name === 'GridLayoutGroup') {
        if (isOn) {
          node.layout = {
            kind: 'grid',
            padding: padding(d.m_Padding),
            align: anchor(Number(d.m_ChildAlignment)),
            cell: pair(d.m_CellSize),
            spacing: pair(d.m_Spacing),
            corner: Number(d.m_StartCorner),
            axis: Number(d.m_StartAxis),
            constraint: Number(d.m_Constraint),
            count: Number(d.m_ConstraintCount),
          }
        }
      } else if (name === 'RustLayout') {
        if (isOn) {
          const layout: InterfaceLayout = {
            kind: 'stack',
            padding: padding(d.Padding),
            edge: Number(d.Mode),
            spacing: d.Spacing,
            isReversed: !!Number(d.ReverseOrder),
            isFilled: !!Number(d.ChildrenFill),
            isResized: flags(d.ResizeToChildren, d.ResizeToChildrenOpposite),
            skips: [],
          }
          node.layout = layout
          later.push(() => (layout.skips = (d.IgnoreLayout ?? []).map((x: PPtr) => owners.get(x.m_PathID) ?? -1)))
        }
      } else if (name === 'ScrollRect') {
        // Room for a scrollbar that isn't there.
        later.push(() => {
          const view = nodeOf(d.m_Viewport)
          const expands = (bar: PPtr, visibility: unknown) => Number(visibility) === 2 && nodeOf(bar)
          if (view && (expands(d.m_HorizontalScrollbar, d.m_HorizontalScrollbarVisibility) || expands(d.m_VerticalScrollbar, d.m_VerticalScrollbarVisibility))) {
            Object.assign(view, { anchorMin: [0, 0], anchorMax: [1, 1], position: [0, 0], size: [0, 0] })
          }
        })
      } else if ('m_FillRect' in d && 'm_HandleRect' in d) {
        later.push(() => {
          const axis = Number(d.m_Direction) < 2 ? 0 : 1
          const part = d.m_MaxValue > d.m_MinValue ? Math.min(1, Math.max(0, (d.m_Value - d.m_MinValue) / (d.m_MaxValue - d.m_MinValue))) : 0
          const isBackwards = Number(d.m_Direction) % 2 === 1
          const fill = nodeOf(d.m_FillRect)
          const handle = nodeOf(d.m_HandleRect)
          if (fill?.graphic?.kind === 'image' && fill.graphic.type === 3) fill.graphic.fill.amount = part
          else if (fill) {
            Object.assign(fill, { anchorMin: [0, 0], anchorMax: [1, 1] })
            if (isBackwards) fill.anchorMin[axis] = 1 - part
            else fill.anchorMax[axis] = part
          }
          if (handle) {
            Object.assign(handle, { anchorMin: [0, 0], anchorMax: [1, 1] })
            handle.anchorMin[axis] = handle.anchorMax[axis] = isBackwards ? 1 - part : part
          }
        })
      } else if ('m_HandleRect' in d && 'm_Size' in d) {
        later.push(() => {
          const handle = nodeOf(d.m_HandleRect)
          if (!handle) return
          const axis = Number(d.m_Direction) < 2 ? 0 : 1
          const from = (Number(d.m_Direction) % 2 ? 1 - d.m_Value : d.m_Value) * (1 - d.m_Size)
          Object.assign(handle, { anchorMin: [0, 0], anchorMax: [1, 1] })
          handle.anchorMin[axis] = from
          handle.anchorMax[axis] = from + d.m_Size
        })
      }
      if ('AlignSelf' in d && 'Grow' in d) readFlex(node, d, isOn)
      if (d.m_Colors && d.m_TargetGraphic && Number(d.m_Transition) === 1) {
        later.push(() => {
          const target = nodeOf(d.m_TargetGraphic)?.graphic
          const colors = d.m_Colors
          if (target && isOn) target.color = times(target.color, color(Number(d.m_Interactable ?? 1) ? colors.m_NormalColor : colors.m_DisabledColor), colors.m_ColorMultiplier ?? 1)
        })
      }
      // A box that isn't ticked.
      if ('m_IsOn' in d && !Number(d.m_IsOn)) {
        later.push(() => {
          const mark = nodeOf(d.graphic)
          if (mark?.graphic) mark.graphic.color = [mark.graphic.color[0], mark.graphic.color[1], mark.graphic.color[2], 0]
        })
      }
      node.scripts.push(name)
    }

    const visit = async (info: AssetObject, parent: number): Promise<void> => {
      const t = await file.read(info)
      const owner = t.m_GameObject && file.getObject(t.m_GameObject.m_PathID)
      if (!owner || owner.classID !== CLASS_GAMEOBJECT) {
        return
      }
      const object = await file.read(owner)
      const { z, w } = t.m_LocalRotation ?? { z: 0, w: 1 }
      const isRect = info.classID === CLASS_RECTTRANSFORM
      const node: InterfaceNode = {
        name: String(object.m_Name),
        parent,
        // Prefabs are stored turned off.
        isActive: parent < 0 || !!Number(object.m_IsActive),
        anchorMin: isRect ? pair(t.m_AnchorMin) : [0.5, 0.5],
        anchorMax: isRect ? pair(t.m_AnchorMax) : [0.5, 0.5],
        position: pair(isRect ? t.m_AnchoredPosition : t.m_LocalPosition),
        size: isRect ? pair(t.m_SizeDelta) : [0, 0],
        pivot: isRect ? pair(t.m_Pivot) : [0.5, 0.5],
        scale: pair(t.m_LocalScale),
        turn: 2 * Math.atan2(z, w),
        scripts: [],
      }
      const index = nodes.push(node) - 1
      owners.set(info.pathID, index)
      if (parent < 0) {
        // The path of the prefab is its name.
        node.name = node.name.slice(node.name.lastIndexOf('/') + 1).replace(/\.prefab$/, '')
        // The game sets these when it opens one.
        node.scale = [1, 1]
        node.turn = 0
      }
      for (const { component } of object.m_Component ?? []) {
        const part = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
        if (!part) {
          continue
        }
        owners.set(part.pathID, index)
        if (part.classID === CLASS_CANVASGROUP) {
          const group = await file.read(part)
          if (Number(group.m_Enabled ?? 1)) {
            node.alpha = group.m_Alpha
            node.isAlphaOwn = !!Number(group.m_IgnoreParentGroups)
          }
        } else if (part.classID === CLASS_CANVAS) {
          node.isCanvas = true
          node.isCanvasOff = !Number((await file.read(part)).m_Enabled ?? 1)
        } else if (part.classID === CLASS_MONOBEHAVIOUR) {
          const script = await db.scriptName(file, part).catch(() => '')
          if (script) await readScript(node, script, await file.read(part))
        }
      }
      for (const child of t.m_Children ?? []) {
        const next = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
        if (next && (next.classID === CLASS_RECTTRANSFORM || next.classID === CLASS_TRANSFORM)) {
          await visit(next, index)
        }
      }
    }
    for (const top of tops) {
      await visit(top, -1)
    }
    for (const run of later) run()
    return data
  }

  /** The path of a font as a picture of its letters. The game also has most of them as files, and some that it fills while it runs. */
  private async findFont(found: ResolvedAsset | null): Promise<string> {
    this.fontPaths ??= this.source.fontPaths()
    const paths = await this.fontPaths
    const path = found ? (await this.source.pathOf(found)).toLowerCase() : ''
    if (paths.includes(path)) {
      return path
    }
    const name = plainName(path || (found ? await this.source.db.nameOf(found).catch(() => '') : ''))
    const same = paths.filter((x) => plainName(x) === name)
    // Unity's own font isn't among the game's.
    return same[0] ?? paths.find((x) => name && plainName(x).startsWith(name.split(/[- ]/)[0]!)) ?? paths.find((x) => plainName(x) === 'roboto-regular') ?? paths[0] ?? ''
  }
}

const plainName = (path: string) =>
  path
    .toLowerCase()
    .slice(path.lastIndexOf('/') + 1)
    .replace(/\.(asset|ttf|otf)$/, '')
    .replace(/^bootstrap /, '')
    .replace(/ - dynamic$/, '')
    .replace(/ sdf.*$/, '')

const NO_LIMITS = { autoWidth: null, autoHeight: null }

/** Unity's older text. */
function plainText(d: any): Omit<InterfaceText, 'font'> {
  const f = d.m_FontData
  const style = Number(f.m_FontStyle)
  return {
    kind: 'text',
    color: color(d.m_Color),
    text: String(d.m_Text ?? ''),
    size: f.m_FontSize,
    fit: Number(f.m_BestFit) ? [f.m_MinSize, f.m_MaxSize] : null,
    isBold: (style & 1) > 0,
    isItalic: (style & 2) > 0,
    isUnderlined: false,
    isStruck: false,
    letters: 0,
    align: anchor(Number(f.m_Alignment)),
    isWrapped: !Number(f.m_HorizontalOverflow),
    isCut: false,
    hasTags: !!Number(f.m_RichText),
    characterSpacing: 0,
    lineSpacing: ((f.m_LineSpacing ?? 1) - 1) * 100,
    margin: [0, 0, 0, 0],
    ...NO_LIMITS,
  }
}

/** TextMesh Pro, and what Rust made of it. */
function meshText(d: any): Omit<InterfaceText, 'font'> {
  const style = Number(d.m_fontStyle)
  const across = Number(d.m_HorizontalAlignment)
  const up = Number(d.m_VerticalAlignment)
  const { x, y, z, w } = d.m_margin ?? { x: 0, y: 0, z: 0, w: 0 }
  const icon = Number(d._icon ?? 0)
  return {
    kind: 'text',
    color: color(d.m_fontColor),
    text: icon ? String.fromCodePoint(icon) : String(d.m_text ?? ''),
    size: d.m_fontSize,
    fit: Number(d.m_enableAutoSizing) ? [d.m_fontSizeMin, d.m_fontSizeMax] : null,
    isBold: (style & 1) > 0,
    isItalic: (style & 2) > 0,
    isUnderlined: (style & 4) > 0,
    isStruck: (style & 64) > 0,
    letters: style & (16 | 32) ? 1 : style & 8 ? -1 : 0,
    align: [across & 2 ? 0.5 : across & 4 ? 1 : 0, up & (512 | 4096 | 8192) ? 0.5 : up & 1024 ? 1 : 0],
    isWrapped: !!Number(d.m_TextWrappingMode ?? d.m_enableWordWrapping ?? 1),
    isCut: Number(d.m_overflowMode) === 1,
    hasTags: !!Number(d.m_isRichText ?? 1),
    characterSpacing: d.m_characterSpacing ?? 0,
    lineSpacing: d.m_lineSpacing ?? 0,
    margin: [x, w, z, y],
    autoWidth: Number(d.AutoSetWidth) ? limits(d.MinWidth, d.MaxWidth) : null,
    autoHeight: Number(d.AutoSetHeight) ? limits(d.MinHeight, d.MaxHeight) : null,
  }
}

/** Facepunch.Flexbox. A text has other names for its limits, as it had some of these before. */
function readFlex(node: InterfaceNode, d: any, isOn: boolean) {
  if (!isOn) {
    return
  }
  const length = (name: string) => flexLength(d[`Flex${name}`] ?? d[name])
  node.flex = {
    basis: flexLength(d.Basis),
    grow: Number(d.Grow),
    shrink: Number(d.Shrink),
    align: valueOf(d.AlignSelf),
    min: [length('MinWidth'), length('MinHeight')],
    max: [length('MaxWidth'), length('MaxHeight')],
    preferred: [valueOf(d.OverridePreferredWidth), valueOf(d.OverridePreferredHeight)],
    isAbsolute: !!Number(d.IsAbsolute ?? 0),
  }
  if (d.AspectRatio) {
    node.aspect = { mode: 0, ratio: d.AspectRatio.x > 0 && d.AspectRatio.y > 0 ? d.AspectRatio.x / d.AspectRatio.y : 1 }
  }
  const box = { isAutoSized: [!!Number(d.AutoSizeX), !!Number(d.AutoSizeY)] as [boolean, boolean], padding: padding(d.Padding), direction: 0, justify: 0, align: 3, columns: null, columnWidth: 0 }
  if ('FlexDirection' in d) {
    node.box = { ...box, kind: 'line', direction: Number(d.FlexDirection), justify: Number(d.JustifyContent), align: Number(d.AlignItems), gap: [d.Gap, d.Gap] }
  } else if ('ColumnCount' in d) {
    const isFixed = Number(d.FixedColumnCount ?? (d.ColumnMinWidth > 0 ? 0 : 1))
    const gap: Pair = 'Gap' in d ? [d.Gap, d.Gap + (d.ExtraRowGap ?? 0)] : [d.HorizontalSpacing, d.VerticalSpacing]
    node.box = { ...box, kind: 'columns', gap, columns: isFixed ? Math.max(1, Number(d.ColumnCount)) : null, columnWidth: d.ColumnMinWidth }
  }
}
