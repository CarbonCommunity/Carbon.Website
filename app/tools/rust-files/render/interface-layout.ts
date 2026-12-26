import type { FlexBox, FlexLength, InterfaceData, InterfaceImage, InterfaceNode, Pair } from '../interface'
import type { InterfaceFont } from './interface-text'

/** Where a node ended up on its canvas, from the bottom left. */
export interface PlacedNode {
  width: number
  height: number
  /** Takes a point from its own bottom left: x = a·x + c·y + e, y = b·x + d·y + f. */
  matrix: [a: number, b: number, c: number, d: number, e: number, f: number]
}

export interface Arranged {
  /** Null for what is turned off, or in something that is. */
  nodes: (PlacedNode | null)[]
  /** Of each canvas: left, bottom, right, top. They are next to and below each other. */
  screens: [number, number, number, number][]
  /** Which of those are a whole screen, so that nothing next to them is ever seen. */
  isScreen: boolean[]
}

/** What the game would run on. */
const SCREEN: Pair = [1920, 1080]
const PLAIN_SCREEN: Pair = [1280, 720]
/** Between canvases, as a part of how high they are. */
const GAP = 0.15
/** What wants to be larger than this is a page of its own, and gets the whole screen. */
const PAGE: Pair = [900, 560]
/** What depends on each other settles in this many rounds. */
const ROUNDS = 3

const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high)
const lengthOf = (x: FlexLength | null, whole: number, otherwise: number) => (x ? (x.isPart ? (x.value / 100) * whole : x.value) : otherwise)
const pixelsOf = (x: FlexLength | null, otherwise: number) => (x && !x.isPart ? x.value : otherwise)

type Rect = Pick<InterfaceNode, 'anchorMin' | 'anchorMax' | 'position' | 'size' | 'pivot' | 'scale' | 'turn'>

/** Works out where everything is, with the rules of Unity's layouts and of Facepunch.Flexbox. The files have most places as they were last, and none of what a layout decides. */
export function arrange({ nodes, sprites }: InterfaceData, fonts: (InterfaceFont | null)[], isActive: (index: number) => boolean): Arranged {
  const count = nodes.length
  const rects: Rect[] = nodes.map((x) => ({ anchorMin: [...x.anchorMin], anchorMax: [...x.anchorMax], position: [...x.position], size: [...x.size], pivot: [...x.pivot], scale: x.scale, turn: x.turn }))
  const children: number[][] = nodes.map(() => [])
  const isOn: boolean[] = []
  const tops: number[] = []
  for (let i = 0; i < count; i++) {
    const { parent } = nodes[i]!
    isOn.push(isActive(i) && (parent < 0 || isOn[parent]!))
    if (parent < 0) {
      tops.push(i)
      if (nodes[i]!.isCanvas && isWholeScreen(nodes[i]!)) Object.assign(rects[i]!, { anchorMin: [0, 0], anchorMax: [1, 1], size: [0, 0] })
    }
    else if (isOn[i]) children[parent]!.push(i)
  }
  const shown = nodes.map((_, i) => i).filter((i) => isOn[i])
  const around = new Map(tops.map((i) => [i, screenOf(nodes[i]!)]))
  /** What gets its size from where the game puts it is stored without one. It becomes as large as it needs to be. */
  const isLoose = new Map(tops.map((i) => [i, [0, 1].map((axis) => rects[i]!.anchorMin[axis] === rects[i]!.anchorMax[axis] && rects[i]!.size[axis]! <= 0)]))
  const isScreen = new Map(tops.map((i) => [i, isWholeScreen(nodes[i]!)]))

  const sizeOf = (i: number, axis: number): number => {
    const { anchorMin, anchorMax, size } = rects[i]!
    const part = anchorMax[axis]! - anchorMin[axis]!
    if (!part) return size[axis]!
    const { parent } = nodes[i]!
    return part * (parent < 0 ? around.get(i)![axis]! : sizeOf(parent, axis)) + size[axis]!
  }
  const resize = (i: number, axis: number, to: number) => (rects[i]!.size[axis] += to - sizeOf(i, axis))
  const hang = (i: number) => Object.assign(rects[i]!, { anchorMin: [0, 1], anchorMax: [0, 1] })
  const fontOf = (i: number) => {
    const graphic = nodes[i]!.graphic
    return graphic?.kind === 'text' ? fonts[graphic.font] : null
  }
  const textOf = (i: number) => nodes[i]!.graphic as Extract<InterfaceNode['graphic'], { kind: 'text' }>
  // Measuring is most of the work, and rounds ask for the same again.
  const measured = new Map<string, Pair>()
  const measure = (i: number, width: number): Pair => {
    const font = fontOf(i)
    if (!font) return [0, 0]
    const key = `${i}|${textOf(i).isWrapped ? width : ''}`
    let known = measured.get(key)
    if (!known) {
      const [left, bottom, right, top] = textOf(i).margin.map((x) => Math.max(0, x)) as [number, number, number, number]
      const block = font.measure(textOf(i), width - left - right)
      measured.set(key, (known = [block.width + left + right, block.height + top + bottom]))
    }
    return known
  }

  // ---- Unity's layouts ----
  const totals = nodes.map((): { min: Pair; preferred: Pair; flexible: Pair } => ({ min: [0, 0], preferred: [0, 0], flexible: [0, 0] }))
  const imageSize = ({ sprite: number, type }: InterfaceImage, axis: number) => {
    const sprite = sprites[number]
    if (!sprite) return 0
    const pixels = type === 1 || type === 2 ? sprite.border[axis]! + sprite.border[axis + 2]! : sprite.size[axis]!
    return (pixels * 100) / sprite.pixelsPerUnit
  }
  const wants = (i: number, axis: number) => {
    const { asks, graphic, layout } = nodes[i]!
    const own = layout && layout.kind !== 'stack' ? totals[i]! : null
    const pick = (asked: number | undefined, otherwise: number) => (asked !== undefined && asked >= 0 ? asked : otherwise)
    const min = pick(asks?.min[axis], own?.min[axis] ?? 0)
    const content = graphic?.kind === 'image' ? imageSize(graphic, axis) : graphic?.kind === 'text' && fontOf(i) ? measure(i, axis ? sizeOf(i, 0) : Infinity)[axis]! : 0
    return { min, preferred: Math.max(min, pick(asks?.preferred[axis], Math.max(content, own?.preferred[axis] ?? 0))), flexible: pick(asks?.flexible[axis], own?.flexible[axis] ?? 0) }
  }
  const placedIn = (i: number) => children[i]!.filter((x) => !nodes[x]!.asks?.isIgnored)
  const childWants = (child: number, axis: number, layout: { controls: Pair; expands: Pair }) => {
    const size = rects[child]!.size[axis]!
    const out = layout.controls[axis] ? wants(child, axis) : { min: size, preferred: size, flexible: 0 }
    if (layout.expands[axis]) out.flexible = Math.max(out.flexible, 1)
    return out
  }
  /** `at` is counted from the left or the top. */
  const setChild = (child: number, axis: number, at: number, size: number | null, scale: number) => {
    const rect = rects[child]!
    hang(child)
    if (size !== null) rect.size[axis] = size
    const long = rect.size[axis]!
    rect.position[axis] = axis ? -at - long * (1 - rect.pivot[1]) * scale : at + long * rect.pivot[0] * scale
  }

  function gather(i: number, axis: number) {
    const { layout } = nodes[i]!
    if (!layout || layout.kind === 'stack') return
    const pad = axis ? layout.padding[1] + layout.padding[3] : layout.padding[0] + layout.padding[2]
    const list = placedIn(i)
    const total = { min: pad, preferred: pad, flexible: 0 }
    if (layout.kind === 'grid') {
      const { constraint, count: fixed, cell, spacing } = layout
      const some = Math.max(1, list.length)
      const across = constraint === 1 ? fixed : constraint === 2 ? Math.ceil(some / fixed) : null
      const lengthFor = (cells: number) => pad + (cell[axis]! + spacing[axis]!) * cells - spacing[axis]!
      if (axis === 0) {
        total.min = lengthFor(across ?? 1)
        total.preferred = lengthFor(across ?? Math.ceil(Math.sqrt(some)))
      } else {
        const columns = across ?? Math.max(1, Math.floor((sizeOf(i, 0) - layout.padding[0] - layout.padding[2] + spacing[0] + 0.001) / (cell[0] + spacing[0])))
        total.min = total.preferred = lengthFor(constraint === 2 ? fixed : Math.ceil(some / columns))
      }
    } else {
      const isAcross = (layout.kind === 'column') !== (axis === 1)
      for (const child of list) {
        const want = childWants(child, axis, layout)
        const scale = layout.scales[axis] ? rects[child]!.scale[axis]! : 1
        if (isAcross) {
          total.min = Math.max(total.min, want.min * scale + pad)
          total.preferred = Math.max(total.preferred, want.preferred * scale + pad)
          total.flexible = Math.max(total.flexible, want.flexible * scale)
        } else {
          total.min += want.min * scale + layout.spacing
          total.preferred += want.preferred * scale + layout.spacing
          total.flexible += want.flexible * scale
        }
      }
      if (!isAcross && list.length) {
        total.min -= layout.spacing
        total.preferred -= layout.spacing
      }
      total.preferred = Math.max(total.min, total.preferred)
    }
    for (const name of ['min', 'preferred', 'flexible'] as const) totals[i]![name][axis] = total[name]
  }

  /** How much room the things in it take. */
  function needs(i: number, axis: number): number {
    const { layout, asks } = nodes[i]!
    let most = Math.max(asks?.preferred[axis] ?? 0, asks?.min[axis] ?? 0, layout && layout.kind !== 'stack' ? totals[i]!.preferred[axis]! : 0)
    if (layout && layout.kind !== 'stack' && axis) return most
    for (const child of children[i]!) {
      const { anchorMin, anchorMax, size } = nodes[child]!
      const part = anchorMax[axis]! - anchorMin[axis]!
      const own = part > 0 ? (needs(child, axis) - size[axis]!) / part : size[axis]! > 0 ? size[axis]! : needs(child, axis)
      most = Math.max(most, own)
    }
    return Math.min(most, SCREEN[axis]!)
  }

  function spread(i: number, axis: number) {
    const { layout, fits, aspect, flex } = nodes[i]!
    if (fits?.[axis]) resize(i, axis, wants(i, axis)[fits[axis] === 1 ? 'min' : 'preferred'])
    if (aspect && !flex) keepAspect(i, axis, aspect)
    if (!layout) return
    if (layout.kind === 'stack') {
      if (axis === 1) stack(i, layout)
      return
    }
    const size = sizeOf(i, axis)
    const [before, after] = axis ? [layout.padding[3], layout.padding[1]] : [layout.padding[0], layout.padding[2]]
    const align = layout.align[axis]!
    const startFor = (needed: number) => before + (size - needed - before - after) * align
    const list = placedIn(i)
    if (layout.kind === 'grid') {
      // Both at once, when the height is known as well.
      if (axis === 1) fillGrid(i, layout, list)
      return
    }
    const isAcross = (layout.kind === 'column') !== (axis === 1)
    if (isAcross) {
      const inner = size - before - after
      for (const child of list) {
        const want = childWants(child, axis, layout)
        const scale = layout.scales[axis] ? rects[child]!.scale[axis]! : 1
        const needed = clamp(inner, want.min, want.flexible > 0 ? size : want.preferred)
        const start = startFor(needed * scale)
        if (layout.controls[axis]) setChild(child, axis, start, needed, scale)
        else setChild(child, axis, start + (needed - rects[child]!.size[axis]!) * align, null, scale)
      }
      return
    }
    const total = totals[i]!
    const surplus = size - total.preferred[axis]!
    let at = before
    let share = 0
    if (surplus > 0) {
      if (!total.flexible[axis]) at = startFor(total.preferred[axis]! - before - after)
      else share = surplus / total.flexible[axis]!
    }
    const range = total.preferred[axis]! - total.min[axis]!
    const between = range ? clamp((size - total.min[axis]!) / range, 0, 1) : 0
    for (const child of layout.isReversed ? [...list].reverse() : list) {
      const want = childWants(child, axis, layout)
      const scale = layout.scales[axis] ? rects[child]!.scale[axis]! : 1
      const long = want.min + (want.preferred - want.min) * between + want.flexible * share
      if (layout.controls[axis]) setChild(child, axis, at, long, scale)
      else setChild(child, axis, at + (long - rects[child]!.size[axis]!) * align, null, scale)
      at += long * scale + layout.spacing
    }
  }

  function fillGrid(i: number, { padding, align, cell, spacing, corner, axis, constraint, count: fixed }: Extract<InterfaceNode['layout'], { kind: 'grid' }>, list: number[]) {
    const [width, height] = [sizeOf(i, 0), sizeOf(i, 1)]
    const fit = (size: number, pad: number, k: 0 | 1) => (cell[k] + spacing[k] <= 0 ? 1000 : Math.max(1, Math.floor((size - pad + spacing[k] + 0.001) / (cell[k] + spacing[k]))))
    let across = 1
    let down = 1
    if (constraint === 1) {
      across = fixed
      if (list.length > across) down = Math.ceil(list.length / across)
    } else if (constraint === 2) {
      down = fixed
      if (list.length > down) across = Math.ceil(list.length / down)
    } else {
      across = fit(width, padding[0] + padding[2], 0)
      down = fit(height, padding[1] + padding[3], 1)
    }
    const inLine = axis === 0 ? across : down
    const columns = axis === 0 ? clamp(across, 1, Math.max(1, list.length)) : clamp(across, 1, Math.ceil(list.length / inLine) || 1)
    const rows = axis === 0 ? clamp(down, 1, Math.ceil(list.length / inLine) || 1) : clamp(down, 1, Math.max(1, list.length))
    const needed = [columns * (cell[0] + spacing[0]) - spacing[0], rows * (cell[1] + spacing[1]) - spacing[1]] as const
    const left = padding[0] + (width - needed[0] - padding[0] - padding[2]) * align[0]
    const top = padding[3] + (height - needed[1] - padding[1] - padding[3]) * align[1]
    list.forEach((child, n) => {
      let x = axis === 0 ? n % inLine : Math.floor(n / inLine)
      let y = axis === 0 ? Math.floor(n / inLine) : n % inLine
      if (corner % 2 === 1) x = columns - 1 - x
      if (corner > 1) y = rows - 1 - y
      setChild(child, 0, left + (cell[0] + spacing[0]) * x, cell[0], 1)
      setChild(child, 1, top + (cell[1] + spacing[1]) * y, cell[1], 1)
    })
  }

  function keepAspect(i: number, axis: number, { mode, ratio }: { mode: number; ratio: number }) {
    if (!ratio) return
    if (mode === 1 && axis === 1) resize(i, 1, sizeOf(i, 0) / ratio)
    else if (mode === 2 && axis === 0) resize(i, 0, sizeOf(i, 1) * ratio)
    else if (mode > 2 && axis === 1) {
      const { parent } = nodes[i]!
      const outer: Pair = parent < 0 ? around.get(i)! : [sizeOf(parent, 0), sizeOf(parent, 1)]
      const isWide = outer[1] * ratio < outer[0] !== (mode === 3)
      Object.assign(rects[i]!, { anchorMin: [0, 0], anchorMax: [1, 1], position: [0, 0], size: [0, 0] })
      if (isWide) rects[i]!.size[1] = outer[0] / ratio - outer[1]
      else rects[i]!.size[0] = outer[1] * ratio - outer[0]
    }
  }

  /** Rust's own, from before the game had flexboxes. */
  function stack(i: number, { padding, edge, spacing, isReversed, isFilled, isResized, skips }: Extract<InterfaceNode['layout'], { kind: 'stack' }>) {
    // 0 is the top, 1 left, 2 right, 3 the bottom.
    const axis = edge === 1 || edge === 2 ? 0 : 1
    const other = 1 - axis
    const isEnd = edge === 0 || edge === 2
    const size: Pair = [sizeOf(i, 0), sizeOf(i, 1)]
    const inset = (child: number, k: number, fromEnd: boolean, at: number, long: number) => {
      const rect = rects[child]!
      rect.anchorMin[k] = rect.anchorMax[k] = fromEnd ? 1 : 0
      rect.size[k] = long
      rect.position[k] = fromEnd ? -at - long * (1 - rect.pivot[k]!) : at + long * rect.pivot[k]!
    }
    let at = [padding[3], padding[0], padding[2], padding[1]][edge]!
    let widest = 0
    let last = 0
    const list = children[i]!.filter((x) => !skips.includes(x))
    for (const child of isReversed ? list.reverse() : list) {
      const own: Pair = [sizeOf(child, 0), sizeOf(child, 1)]
      inset(child, axis, isEnd, at, own[axis]!)
      const free = other ? size[1] - padding[1] - padding[3] : size[0] - padding[0] - padding[2]
      inset(child, other, other === 1, other ? padding[3] : padding[0], isFilled ? free : own[other]!)
      at += own[axis]! + spacing
      last = spacing
      widest = Math.max(widest, own[other]!)
    }
    if (isResized[0]) resize(i, axis, at - last + (axis ? padding[1] : padding[2]))
    if (isResized[1] && !isFilled) resize(i, other, widest + (other ? padding[1] + padding[3] : padding[0] + padding[2]))
  }

  // ---- Facepunch.Flexbox ----
  const preferred: Pair[] = nodes.map(() => [0, 0])
  const flexIn = nodes.map((x, i) => {
    const list = x.box ? children[i]!.filter((child) => nodes[child]!.flex && !nodes[child]!.flex!.isAbsolute) : []
    return x.box?.kind === 'line' && x.box.direction % 2 ? list.reverse() : list
  })
  const columnsOf: number[] = []
  const likes = (i: number, axis: number) => {
    const { flex, box } = nodes[i]!
    if (!box) return preferred[i]![axis]!
    return clamp(flex!.preferred[axis] ?? preferred[i]![axis]!, pixelsOf(flex!.min[axis]!, 0), pixelsOf(flex!.max[axis]!, Infinity))
  }

  function measureFlex(i: number, axis: number) {
    const { flex, box, aspect, graphic } = nodes[i]!
    if (!flex) return
    if (!box) {
      if (aspect) preferred[i]![axis] = axis ? rects[i]!.size[0] / aspect.ratio : pixelsOf(flex.min[0], 1)
      else if (graphic?.kind === 'text') {
        const size = measure(i, axis ? rects[i]!.size[0] : pixelsOf(flex.max[0], Infinity))
        for (const k of axis ? [1] : [0, 1]) preferred[i]![k] = Math.max(Math.min(size[k]!, pixelsOf(flex.max[k]!, Infinity)), pixelsOf(flex.min[k]!, 0))
      }
      return
    }
    const list = flexIn[i]!
    for (const child of list) {
      if (!axis && !nodes[child]!.flex!.isAbsolute) Object.assign(hang(child), { pivot: [0, 1], turn: 0 })
      measureFlex(child, axis)
    }
    const pad = axis ? box.padding[1] + box.padding[3] : box.padding[0] + box.padding[2]
    const longs = list.map((x) => likes(x, axis) * rects[x]!.scale[axis]!)
    const isMain = box.kind === 'columns' || (box.direction < 2) === (axis === 0)
    let content = 0
    if (box.kind === 'line') content = isMain ? longs.reduce((sum, x) => sum + x, 0) + box.gap[0] * Math.max(0, list.length - 1) : Math.max(0, ...longs)
    else {
      const columns = axis ? columnsOf[i]! : box.columns === null ? list.length : Math.min(box.columns, list.length)
      const sums = new Array<number>(Math.max(1, columns)).fill(0)
      longs.forEach((x, n) => {
        const k = n % sums.length
        sums[k] = axis ? sums[k]! + x + (n >= sums.length ? box.gap[1] : 0) : Math.max(sums[k]!, x)
      })
      content = axis ? Math.max(...sums) : sums.reduce((sum, x) => sum + x, 0) + box.gap[0] * Math.max(0, columns - 1)
    }
    const low = Math.max(pixelsOf(flex.min[axis]!, 0), isMain ? pixelsOf(flex.basis, 0) : 0)
    preferred[i]![axis] = flex.isAbsolute && !box.isAutoSized[axis] && box.kind === 'line' ? sizeOf(i, axis) : clamp(content + pad, low, Math.max(low, pixelsOf(flex.max[axis]!, Infinity)))
  }

  /** `size` is how long the box is here. */
  function layFlex(i: number, axis: number, size: number) {
    const { box } = nodes[i]!
    if (!box) return
    const [before, after] = axis ? [box.padding[3], box.padding[1]] : [box.padding[0], box.padding[2]]
    const inner = size - before - after
    const settle = (child: number, at: number, long: number) => {
      layFlex(child, axis, long)
      rects[child]!.size[axis] = long
      rects[child]!.position[axis] = axis ? -at : at
    }
    if (box.kind === 'columns') layColumns(i, axis, box, inner, before, settle)
    else if ((box.direction < 2) === (axis === 0)) layLine(i, axis, box, inner, before, settle)
    else {
      for (const child of flexIn[i]!) {
        const { min, max, align } = nodes[child]!.flex!
        const scale = rects[child]!.scale[axis]!
        const room = scale > 0 ? inner / scale : 0
        const where = align ?? box.align
        const long = clamp(where === 3 ? room : likes(child, axis), lengthOf(min[axis]!, room, 0), lengthOf(max[axis]!, room, Infinity))
        settle(child, before + (where === 1 ? inner - long * scale : where === 2 ? (inner - long * scale) / 2 : 0), long)
      }
    }
  }

  type Settle = (child: number, at: number, long: number) => void

  function layLine(i: number, axis: number, box: FlexBox, inner: number, before: number, settle: Settle) {
    const list = flexIn[i]!
    const gaps = box.gap[0] * Math.max(0, list.length - 1)
    const parts = list.map((child) => {
      const flex = nodes[child]!.flex!
      const min = lengthOf(flex.min[axis]!, inner - gaps, 0)
      const max = lengthOf(flex.max[axis]!, inner - gaps, Infinity)
      return { child, min, max, size: Math.min(Math.max(lengthOf(flex.basis, inner - gaps, likes(child, axis)), min), max), scale: rects[child]!.scale[axis]!, grow: flex.grow, shrink: flex.shrink, isOpen: min < max }
    })
    const used = parts.reduce((sum, x) => sum + x.size * x.scale, gaps)
    const isGrowing = inner > used
    let left = Math.abs(inner - used)
    const weights = parts.reduce((sum, x) => sum + (isGrowing ? x.grow : x.shrink), 0)
    // Whoever can't take its share leaves it for another round.
    while (parts.some((x) => x.isOpen)) {
      let sum = weights
      for (const part of parts) {
        if (!part.isOpen) continue
        const weight = isGrowing ? part.grow : part.shrink
        if (left <= 0 || weight <= 0) {
          part.isOpen = false
          continue
        }
        const share = clamp(isGrowing ? part.max - part.size : part.size - part.min, 0, (weight / sum) * left)
        if (part.scale > 0) part.size += ((isGrowing ? 1 : -1) * share) / part.scale
        left -= share
        sum -= weight
        if (share <= 1e-4) part.isOpen = false
      }
    }
    let long = Math.min(parts.reduce((sum, x) => sum + x.size * x.scale, gaps), inner)
    let extra = 0
    let offset = 0
    const { justify } = box
    if (justify === 3 && list.length > 1) extra = (inner - long) / (list.length - 1)
    else if (justify === 4) offset = (extra = (inner - long) / Math.max(1, list.length)) / 2
    else if (justify === 5) offset = extra = (inner - long) / (Math.max(1, list.length) + 1)
    if (extra || justify > 3) long = inner
    const isReversed = box.direction % 2 === 1
    let at = before + (justify === 1 ? (isReversed ? 0 : inner - long) : justify === 2 ? (inner - long) / 2 : (isReversed ? inner - long : 0) + offset)
    for (const part of parts) {
      settle(part.child, at, part.size)
      at += part.size * part.scale + box.gap[0] + extra
    }
  }

  function layColumns(i: number, axis: number, box: FlexBox, inner: number, before: number, settle: Settle) {
    if (!axis) columnsOf[i] = box.columns ?? Math.max(1, Math.floor((inner + box.gap[0]) / (box.columnWidth + box.gap[0])))
    const columns = columnsOf[i]!
    const width = (inner - box.gap[0] * (columns - 1)) / columns
    const offsets = new Array<number>(columns).fill(0)
    let across = 0
    flexIn[i]!.forEach((child, n) => {
      const { min, max } = nodes[child]!.flex!
      const k = n % columns
      const long = clamp(axis ? likes(child, 1) : width, lengthOf(min[axis]!, inner, 0), lengthOf(max[axis]!, inner, Infinity))
      const scaled = long * rects[child]!.scale[axis]!
      if (axis) {
        settle(child, before + offsets[k]!, long)
        offsets[k]! += scaled + box.gap[1]
      } else {
        if (!k) across = 0
        settle(child, before + across, long)
        across += scaled + box.gap[0]
      }
    })
  }

  function runFlex(i: number) {
    const { flex, box } = nodes[i]!
    const loose = isLoose.get(i)
    const isAuto = [0, 1].map((axis) => (flex!.isAbsolute && box!.isAutoSized[axis]) || loose?.[axis])
    for (const axis of [0, 1]) {
      measureFlex(i, axis)
      layFlex(i, axis, isAuto[axis] ? preferred[i]![axis]! : sizeOf(i, axis))
      if (isAuto[axis]) resize(i, axis, preferred[i]![axis]!)
    }
    if (!loose || !(loose[0] || loose[1]) || (preferred[i]![0] < PAGE[0] && preferred[i]![1] < PAGE[1])) return
    for (const axis of [0, 1]) {
      if (loose[axis]) resize(i, axis, SCREEN[axis]!)
    }
    isScreen.set(i, true)
    isLoose.delete(i)
    runFlex(i)
  }

  const backwards = [...shown].reverse()
  const boxes = shown.filter((i) => nodes[i]!.box && (nodes[i]!.flex!.isAbsolute || !nodes[nodes[i]!.parent]?.flex))
  const selfSized = shown.filter((i) => fontOf(i) && !nodes[i]!.flex && (textOf(i).autoWidth || textOf(i).autoHeight))
  const isLaidOut = tops.some((i) => isLoose.get(i)!.some(Boolean)) || shown.some((i) => nodes[i]!.layout || nodes[i]!.fits || nodes[i]!.aspect)
  for (let round = 0; round < ROUNDS; round++) {
    for (const i of selfSized) {
      const { autoWidth, autoHeight } = textOf(i)
      if (autoWidth) resize(i, 0, clamp(measure(i, Infinity)[0], ...autoWidth))
      if (autoHeight) resize(i, 1, clamp(measure(i, sizeOf(i, 0))[1], ...autoHeight))
    }
    if (isLaidOut) {
      for (const axis of [0, 1]) {
        for (const i of backwards) gather(i, axis)
        for (const i of tops) {
          if (isLoose.get(i)?.[axis] && !nodes[i]!.flex) resize(i, axis, needs(i, axis))
        }
        for (const i of shown) spread(i, axis)
      }
    }
    for (const i of boxes) runFlex(i)
  }

  // ---- Where that puts everything ----
  const placed: (PlacedNode | null)[] = nodes.map(() => null)
  const screens: Arranged['screens'] = []
  for (const i of shown) {
    const { parent } = nodes[i]!
    const { anchorMin, anchorMax, position, pivot, scale, turn } = rects[i]!
    const width = sizeOf(i, 0)
    const height = sizeOf(i, 1)
    if (parent < 0) {
      placed[i] = { width, height, matrix: [1, 0, 0, 1, 0, 0] }
      screens.push([0, 0, width, height])
      continue
    }
    const outer = placed[parent]!
    const x = (anchorMin[0] + (anchorMax[0] - anchorMin[0]) * pivot[0]) * outer.width + position[0]
    const y = (anchorMin[1] + (anchorMax[1] - anchorMin[1]) * pivot[1]) * outer.height + position[1]
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const own = [cos * scale[0], sin * scale[0], -sin * scale[1], cos * scale[1]] as const
    const e = x - own[0] * pivot[0] * width - own[2] * pivot[1] * height
    const f = y - own[1] * pivot[0] * width - own[3] * pivot[1] * height
    const [a, b, c, d, g, h] = outer.matrix
    placed[i] = { width, height, matrix: [a * own[0] + c * own[1], b * own[0] + d * own[1], a * own[2] + c * own[3], b * own[2] + d * own[3], a * e + c * f + g, b * e + d * f + h] }
  }
  if (screens.length > 1) spreadOut(nodes, placed, screens)
  return { nodes: placed, screens, isScreen: tops.filter((i) => isOn[i]).map((i) => isScreen.get(i)!) }
}

/** Puts canvases in rows, by what is on them: many are a lot larger than that. */
function spreadOut(nodes: InterfaceNode[], placed: (PlacedNode | null)[], screens: Arranged['screens']) {
  const groups: number[][] = []
  const areas: [number, number, number, number][] = []
  nodes.forEach(({ parent, graphic }, i) => {
    const node = placed[i]
    if (!node) return
    if (parent < 0) {
      groups.push([])
      areas.push([Infinity, Infinity, -Infinity, -Infinity])
    }
    groups.at(-1)!.push(i)
    if (!graphic) return
    const area = areas.at(-1)!
    const [a, b, c, d, e, f] = node.matrix
    for (const [x, y] of [[0, 0], [node.width, 0], [0, node.height], [node.width, node.height]] as Pair[]) {
      const [px, py] = [a * x + c * y + e, b * x + d * y + f]
      area.splice(0, 4, Math.min(area[0], px), Math.min(area[1], py), Math.max(area[2], px), Math.max(area[3], py))
    }
  })
  areas.forEach((area, k) => area[0] > area[2] && area.splice(0, 4, ...screens[k]!))
  const wide = Math.max(...areas.map((x) => x[2] - x[0]))
  const high = Math.max(...areas.map((x) => x[3] - x[1]))
  const gap = high * GAP
  const columns = Math.max(1, Math.round(Math.sqrt((areas.length * (high + gap) * 1.4) / (wide + gap || 1))))
  groups.forEach((group, k) => {
    const dx = (k % columns) * (wide + gap) - areas[k]![0]
    const dy = -Math.floor(k / columns) * (high + gap) - areas[k]![3]
    for (const i of group) {
      placed[i]!.matrix[4] += dx
      placed[i]!.matrix[5] += dy
    }
    const [left, bottom, right, top] = screens[k]!
    screens[k] = [left + dx, bottom + dy, right + dx, top + dy]
  })
}

/** What the first node of an interface has around it. A canvas gets its size from the screen. */
function screenOf(node: InterfaceNode): Pair {
  const { screen } = node
  // The menus that use flexboxes are made for all of it.
  if (!screen) return node.flex ? SCREEN : PLAIN_SCREEN
  const across = SCREEN[0] / screen.size[0]
  const up = SCREEN[1] / screen.size[1]
  const scale = screen.match === null ? Math.min(across, up) : across ** (1 - screen.match) * up ** screen.match
  return [SCREEN[0] / scale, SCREEN[1] / scale]
}

/** Until there is a screen for it, a canvas is stored without a size. */
export function isWholeScreen({ isCanvas, size, anchorMin, anchorMax }: InterfaceNode) {
  const isFixed = anchorMin[0] === anchorMax[0] && anchorMin[1] === anchorMax[1]
  return isFixed ? !!isCanvas && (size[0] <= 0 || size[1] <= 0) : true
}
