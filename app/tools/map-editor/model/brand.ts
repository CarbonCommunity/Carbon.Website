import { urlOf } from './pictures'
import type { Edges, Outro, Watermark } from './showcase'

/** What can be drawn: a picture, or the end of the last scene. */
export type Drawable = HTMLImageElement | HTMLCanvasElement

type Context = CanvasRenderingContext2D

const fontOf = (size: number, weight: number) => `${weight} ${size}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`

/** Gets the letters of the texts. A canvas doesn't wait for them, and would write in another font. */
export const loadLetters = (...texts: string[]) => Promise.all([500, 700, 800].map((weight) => document.fonts.load(fontOf(20, weight), texts.join('') || 'A'))).catch(() => {})

const LOGO_MOST = 900

/** Makes a picture file into a logo that is small enough to go along in a map. A PNG as base64. */
export async function makeLogo(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const image = await loadPicture(url)
    // Drawings may have no size of their own.
    const [width, height] = [image.naturalWidth || LOGO_MOST, image.naturalHeight || LOGO_MOST]
    const scale = Math.min(1, LOGO_MOST / Math.max(width, height))
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) })
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function loadPicture(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

export const logoImage = (picture: string | null) => (picture ? loadPicture(urlOf(picture)).catch(() => null) : Promise.resolve(null))

const sizeOfImage = (x: Drawable) => (x instanceof HTMLImageElement ? [x.naturalWidth, x.naturalHeight] : [x.width, x.height])

/** Writes the name or puts the logo into its corner, beside what an app covers. */
export function drawMark(context: Context, width: number, height: number, mark: Watermark, logo: Drawable | null, name: string, covered: Edges | null = null) {
  const text = mark.text.trim() || name
  if (mark.kind === 'none' || (mark.kind === 'logo' ? !logo : !text)) return
  const least = Math.min(width, height)
  const tall = mark.size * least
  const margin = least * 0.035
  const most = width * (1 - (covered ? covered.left + covered.right : 0)) - margin * 2
  context.save()
  context.globalAlpha = mark.opacity
  // So it can be read on snow too.
  context.shadowColor = 'rgb(0 0 0 / 0.55)'
  context.shadowBlur = tall * 0.16
  context.shadowOffsetY = tall * 0.03
  let across: number
  let down = tall
  if (mark.kind === 'logo') {
    const [w, h] = sizeOfImage(logo!)
    across = (tall * w) / h
    const fit = Math.min(1, most / across)
    across *= fit
    down *= fit
  } else {
    context.font = fontOf(tall, 700)
    const fit = Math.min(1, most / context.measureText(text).width)
    down *= fit
    context.font = fontOf(down, 700)
    across = context.measureText(text).width
  }
  const { top, right, bottom, left } = covered ?? { top: 0, right: 0, bottom: 0, left: 0 }
  const x = mark.corner === 'middle' ? (width - across) / 2 : mark.corner.endsWith('left') ? left * width + margin : width - right * width - margin - across
  const y = mark.corner === 'middle' ? (height - down) / 2 : mark.corner.startsWith('top') ? top * height + margin : height - bottom * height - margin - down
  if (mark.kind === 'logo') context.drawImage(logo!, x, y, across, down)
  else {
    context.fillStyle = '#fff'
    context.textBaseline = 'middle'
    context.fillText(text, x, y + down / 2)
  }
  context.restore()
}

/** Darkens the picture towards its corners. */
export function drawVignette(context: Context, width: number, height: number, strength: number) {
  if (!strength) return
  context.save()
  context.translate(width / 2, height / 2)
  context.scale(width / 2, height / 2)
  // 1 is the middle of each side, and the corners are at 1.41.
  const shade = context.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2)
  for (let i = 0; i <= 12; i++) {
    const at = i / 12
    const t = Math.max(0, (at - 0.3) / 0.7)
    shade.addColorStop(at, `rgb(0 0 0 / ${(strength * 0.9 * t * t * (3 - 2 * t)).toFixed(4)})`)
  }
  context.fillStyle = shade
  context.fillRect(-1, -1, 2, 2)
  context.restore()
}

const soft = (t: number) => {
  const x = Math.min(1, Math.max(0, t))
  return 1 - (1 - x) ** 3
}

/** The outro at a time (s) since it began. `last` is the picture the video had before it, or `below` when that is what it's drawn onto. */
export function drawOutro(context: Context, width: number, height: number, outro: Outro, logo: Drawable | null, name: string, second: number, last: Drawable | 'below' | null) {
  const least = Math.min(width, height)
  // Apps have buttons at the side of vertical ones.
  const most = width * (height > width ? 0.76 : 0.88)
  context.save()
  if (last && last !== 'below') context.drawImage(last, 0, 0, width, height)
  const cover = last ? soft(second / 0.8) * (outro.isOverScene ? 0.66 : 1) : 1
  context.globalAlpha = cover
  context.fillStyle = outro.background
  context.fillRect(0, 0, width, height)

  const parts: { height: number; gap: number; draw: (y: number) => void }[] = []
  if (outro.hasLogo && logo) {
    const [w, h] = sizeOfImage(logo)
    const scale = Math.min((least * 0.3) / h, (width * 0.6) / w)
    parts.push({ height: h * scale, gap: least * 0.055, draw: (y) => context.drawImage(logo, (width - w * scale) / 2, y, w * scale, h * scale) })
  }
  const write = (text: string, size: number, weight: number, gap: number) => {
    if (!text) return
    context.font = fontOf(size, weight)
    const fit = size * Math.min(1, most / context.measureText(text).width)
    parts.push({ height: fit, gap, draw: (y) => {
      context.font = fontOf(fit, weight)
      context.fillStyle = outro.color
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(text, width / 2, y + fit / 2)
    } })
  }
  write(outro.title.trim() || name, least * 0.115, 800, least * 0.035)
  write(outro.line.trim(), least * 0.045, 500, 0)
  const all = parts.reduce((sum, x, i) => sum + x.height + (i < parts.length - 1 ? x.gap : 0), 0)
  let y = (height - all) / 2
  parts.forEach((part, i) => {
    const seen = soft((second - 0.35 - i * 0.18) / 0.7)
    context.globalAlpha = seen
    part.draw(y + (1 - seen) * least * 0.025)
    y += part.height + part.gap
  })
  context.restore()
}
