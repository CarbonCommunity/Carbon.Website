import { type FontAtlas, type FontData, GLYPH_SIZE } from '../font'
import type { InterfaceText } from '../interface'

/** A letter in its place: from the top left of the text to where it stands on its line. */
export interface PlacedGlyph {
  /** Where the font has its numbers. */
  at: number
  x: number
  /** Down. */
  y: number
  size: number
  isBold: boolean
  /** From a tag, instead of the color of the text. */
  color: [number, number, number] | null
  /** Times that of the text. */
  alpha: number
}

export interface TextBlock {
  width: number
  height: number
  size: number
  glyphs: PlacedGlyph[]
  /** Under or through a line: from its top left, with its height. */
  rules: [x: number, y: number, width: number, height: number][]
}

interface Letter {
  code: number
  size: number
  isBold: boolean
  color: [number, number, number] | null
  alpha: number
}

const TAG = /<(\/?)([a-z-]+|#[0-9a-f]{3,8})(?:\s*=\s*"?([^">]*)"?)?[^<>]*>/gi
/** Those that change what this doesn't draw. The rest is shown the way it was written, as in the game. */
const SILENT = /^(align|allcaps|cspace|font|font-weight|gradient|i|indent|line-height|line-indent|link|lowercase|margin|mark|material|mspace|nobr|noparse|page|pos|rotate|s|smallcaps|space|sprite|style|sub|sup|u|uppercase|voffset|width)$/
const NAMED: Record<string, string> = { red: '#f00', green: '#008000', blue: '#00f', white: '#fff', black: '#000', yellow: '#ff0', orange: '#ff8000', purple: '#a020f0', grey: '#808080', gray: '#808080', lightblue: '#add8e6' }

function readColor(text: string): { color: [number, number, number]; alpha: number } | null {
  const hex = (NAMED[text.toLowerCase()] ?? text).slice(1)
  if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) {
    return null
  }
  const parts = hex.length < 6 ? [...hex].map((x) => parseInt(x + x, 16) / 255) : hex.match(/../g)!.map((x) => parseInt(x, 16) / 255)
  return { color: [parts[0]!, parts[1]!, parts[2]!], alpha: parts[3] ?? 1 }
}

/** Sizes and places letters the way TextMesh Pro does, for one of the game's fonts. */
export class InterfaceFont {
  private readonly places: Map<number, number>
  readonly atlas: FontAtlas

  constructor(data: FontData) {
    this.atlas = data.atlas!
    this.places = new Map(data.characters.map((x, i) => [x, i * GLYPH_SIZE]))
  }

  /** What a text takes up when it can get as wide as this. */
  measure(text: InterfaceText, width = Infinity, size = text.size): TextBlock {
    return this.set(text, this.lettersOf(text, size), size, text.isWrapped ? width : Infinity, Infinity, true)
  }

  /** The text in a rectangle, as large as it may get there. */
  place(text: InterfaceText, width: number, height: number): TextBlock {
    const wrap = text.isWrapped ? width : Infinity
    let size = text.size
    if (text.fit) {
      let [low, high] = [text.fit[0], Math.max(...text.fit)]
      // Nothing has a limit of 0.
      if (!high) high = text.size
      const fits = (x: number) => {
        const block = this.set(text, this.lettersOf(text, x), x, wrap, Infinity, true)
        return block.width <= width + 0.01 && block.height <= height + 0.01
      }
      if (fits(high)) low = high
      while (high - low > 0.5) {
        const middle = (low + high) / 2
        if (fits(middle)) low = middle
        else high = middle
      }
      size = low
    }
    return this.set(text, this.lettersOf(text, size), size, wrap, text.isCut ? width : Infinity, false)
  }

  private lettersOf(text: InterfaceText, base: number): Letter[] {
    const out: Letter[] = []
    const colors: Pick<Letter, 'color' | 'alpha'>[] = [{ color: null, alpha: 1 }]
    const sizes = [base]
    let bold = text.isBold ? 1 : 0
    const add = (part: string) => {
      const shown = text.letters > 0 ? part.toUpperCase() : text.letters < 0 ? part.toLowerCase() : part
      for (const character of shown) out.push({ code: character.codePointAt(0)!, size: sizes.at(-1)!, isBold: bold > 0, ...colors.at(-1)! })
    }
    const whole = text.text.replace(/\\n/g, '\n').replace(/\r|\u200b/g, '')
    if (!text.hasTags) {
      add(whole)
      return out
    }
    let from = 0
    for (const found of whole.matchAll(TAG)) {
      const [all, slash, tag, value = ''] = found
      const name = tag!.toLowerCase()
      const isEnd = !!slash
      const isColor = name === 'color' || name[0] === '#'
      if (!isColor && !['b', 'br', 'size', 'alpha'].includes(name) && !SILENT.test(name)) continue
      add(whole.slice(from, found.index))
      from = found.index + all.length
      if (isColor) {
        const color = readColor(name === 'color' ? value : name)
        if (isEnd) colors.length > 1 && colors.pop()
        else colors.push(color ?? colors.at(-1)!)
      } else if (name === 'alpha') {
        colors[colors.length - 1] = { ...colors.at(-1)!, alpha: parseInt(value.replace('#', ''), 16) / 255 || 0 }
      } else if (name === 'size') {
        if (isEnd) sizes.length > 1 && sizes.pop()
        else {
          const number = parseFloat(value) || base
          sizes.push(value.endsWith('%') ? (base * number) / 100 : value.endsWith('em') ? base * number : /^[+-]/.test(value) ? base + number : (number * base) / text.size)
        }
      } else if (name === 'b') bold += isEnd ? -1 : 1
      else if (name === 'br') add('\n')
    }
    add(whole.slice(from))
    return out
  }

  private advance({ code, size }: Letter, spacing: number) {
    const at = this.places.get(code)
    const em = at === undefined ? (code === 32 || code === 160 ? this.atlas.size / 4 : 0) : this.atlas.glyphs[at + 8]!
    return (em * size) / this.atlas.size + (spacing * size) / 100
  }

  private set(text: InterfaceText, letters: Letter[], base: number, width: number, cut: number, isMeasured: boolean): TextBlock {
    const { atlas } = this
    const spacing = text.characterSpacing
    const lines: { letters: Letter[]; width: number }[] = []
    let line: Letter[] = []
    const widthOf = (list: Letter[]) => list.reduce((sum, x) => sum + this.advance(x, spacing), 0)
    const isSpace = (x: Letter | undefined) => x?.code === 32
    const end = () => {
      let last = line.length
      while (last && isSpace(line[last - 1])) last--
      lines.push({ letters: line, width: widthOf(line.slice(0, last)) })
      line = []
    }
    let used = 0
    /** Where the last word began, to take it along to the next line. */
    let word = 0
    for (const letter of letters) {
      if (letter.code === 10) {
        end()
        used = word = 0
        continue
      }
      const step = this.advance(letter, spacing)
      if (used + step > width + 0.01 && line.length && !isSpace(letter)) {
        const rest = word > 0 ? line.splice(word) : []
        end()
        line = rest
        used = widthOf(rest)
        word = 0
      }
      line.push(letter)
      used += step
      if (isSpace(letter)) word = line.length
    }
    end()

    const scale = base / atlas.size
    const descent = Math.max(0, atlas.lineHeight - atlas.ascent) * scale
    const largest = (list: Letter[]) => (list.length ? Math.max(...list.slice(0, 400).map((x) => x.size)) : base)
    const step = (list: Letter[]) => (atlas.lineHeight / atlas.size) * largest(list) + (text.lineSpacing * base) / 100
    const block: TextBlock = { width: Math.max(0, ...lines.map((x) => x.width)), height: 0, size: base, glyphs: [], rules: [] }
    let baseline = (atlas.ascent / atlas.size) * largest(lines[0]!.letters)
    lines.forEach(({ letters: own, width: long }, i) => {
      if (i) baseline += step(own)
      if (isMeasured) return
      let shown = own
      if (long > cut + 0.5) {
        const dots: Letter[] = Array.from({ length: 3 }, () => ({ ...own[0]!, code: 46 }))
        const room = cut - widthOf(dots)
        let count = 0
        for (let sum = 0; count < own.length && (sum += this.advance(own[count]!, spacing)) <= room; ) count++
        shown = [...own.slice(0, count), ...dots]
        long = widthOf(shown)
      }
      // From the side it is aligned to. Whoever draws it adds the rectangle.
      const left = -long * text.align[0]
      let pen = left
      for (const letter of shown) {
        const at = this.places.get(letter.code)
        if (at !== undefined && atlas.glyphs[at + 6]! > 0) block.glyphs.push({ at, x: pen, y: baseline, size: letter.size, isBold: letter.isBold, color: letter.color, alpha: letter.alpha })
        pen += this.advance(letter, spacing)
      }
      const thick = base / 18
      if (text.isUnderlined) block.rules.push([left, baseline + base * 0.1, long, thick])
      if (text.isStruck) block.rules.push([left, baseline - base * 0.25, long, thick])
    })
    block.height = letters.length ? baseline + descent : 0
    return block
  }
}
