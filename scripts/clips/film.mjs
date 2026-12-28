import { spawn } from 'node:child_process'
import { renameSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { along } from './browser.mjs'

const WIDTH = 960
const HEIGHT = 540
const FPS = 60
/** How long it takes to get closer to something (s). */
const GLIDE = 1
/** How dark everything else gets, and how long that takes (s). */
const DARK = 0.6
const FADE = 0.45
/** Frames made at the same time. */
const AT_ONCE = 8

/** Where the frame is at a time, on its way from one place to the next. */
function frameAt(looks, time) {
  const at = { x: 0.5, y: 0.5, scale: 1 }
  for (const next of looks) {
    if (time <= next.time) break
    const part = Math.min(1, (time - next.time) / GLIDE)
    const eased = part ** 3 * (part * (part * 6 - 15) + 10)
    for (const key of ['x', 'y', 'scale']) at[key] += (next[key] - at[key]) * eased
  }
  return at
}

/** Where the pointer is at a time, on the page. */
function pointerAt({ ways, start }, time) {
  const way = ways.findLast((x) => x.begin <= time)
  if (!way) return start
  return along(way.from, way.to, Math.min(1, (time - way.begin) / Math.max(0.01, way.end - way.begin)))
}

/** Darkens what isn't talked about. From one step to the next, one part gets dark while the other gets bright. */
function drawDark({ focuses }, time, toOut, size) {
  const now = focuses.findLastIndex((x) => x.time <= time)
  if (now < 0) return ''
  const part = Math.min(1, (time - focuses[now].time) / FADE)
  const eased = part * part * (3 - 2 * part)
  const [from, to] = [focuses[now - 1]?.lit ?? [], focuses[now].lit]
  const dark = DARK * ((from.length ? 1 - eased : 0) + (to.length ? eased : 0))
  if (dark < 0.01) return ''
  // While all of it was bright before, what is bright now has no edge to fade in.
  const cut = (lit, much) => lit.map(({ box, at, r }) => {
    if (at) {
      const [x, y] = toOut(at)
      return `<circle cx="${x}" cy="${y}" r="${r * 1.25 * size}" fill="url(#soft)" opacity="${much}"/>`
    }
    const [x, y] = toOut([box[0] - 3, box[1] - 3])
    return `<rect x="${x}" y="${y}" width="${(box[2] + 6) * size}" height="${(box[3] + 6) * size}" fill="#000" opacity="${much}"/>`
  }).join('')
  const edge = (lit, much) => lit.filter((x) => x.box).map(({ box }) => {
    const [x, y] = toOut([box[0] - 3, box[1] - 3])
    return `<rect x="${x}" y="${y}" width="${(box[2] + 6) * size}" height="${(box[3] + 6) * size}" fill="none" stroke="#9ed34f" stroke-width="1.5" opacity="${much * 0.9}"/>`
  }).join('')
  const all = `width="${WIDTH}" height="${HEIGHT}"`
  return `<defs><radialGradient id="soft"><stop offset=".5" stop-color="#000"/><stop offset=".78" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><mask id="lit"><rect ${all} fill="#fff"/>${cut(from, to.length ? 1 - eased : 1)}${cut(to, from.length ? eased : 1)}</mask></defs><rect ${all} fill="#0a0c08" opacity="${dark}" mask="url(#lit)"/>${edge(from, 1 - eased)}${edge(to, eased)}`
}

/** The pointer, with a ring where it clicks and a dot while it holds. */
function drawPointer(taken, time, [x, y]) {
  const seen = Math.max(0, Math.min(1, 1 - (time - taken.hidden) / 0.25))
  if (!seen) return ''
  const press = taken.presses.findLast((p) => p.begin <= time)
  const since = press ? time - press.begin : Infinity
  const isDown = press && time < press.end
  const ring = since < 0.45 ? `<circle r="${6 + 20 * (since / 0.45) ** 0.6}" fill="none" stroke="#9ed34f" stroke-width="3" opacity="${1 - since / 0.45}"/>` : ''
  return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})" opacity="${seen}">${isDown ? '<circle r="9" fill="#9ed34f" opacity=".45"/>' : ''}${ring}<g transform="scale(${isDown ? 1.08 : 1.2}) translate(-4 -2)"><path d="M4 2v17l4.6-4.3 2.9 6.8 3.1-1.3-2.9-6.7H18z" transform="translate(1 1.5)" opacity=".35"/><path d="M4 2v17l4.6-4.3 2.9 6.8 3.1-1.3-2.9-6.7H18z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></g></g>`
}

/** Makes what a page recorded into a clip and a picture, and tells when each step begins (s). */
export async function film(taken, path) {
  const { frames, looks, steps } = taken
  if (!frames.length) throw new Error('Nothing was recorded.')
  const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${WIDTH}x${HEIGHT}`, '-r', String(FPS), '-i', '-', '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-row-mt', '1', '-threads', '8', '-cpu-used', '2', '-g', '600', '-pix_fmt', 'yuv420p', '-an', `${path}.new.webm`], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((resolve, reject) => encoder.on('close', (code) => (code ? reject(new Error(`ffmpeg: ${code}`)) : resolve())))
  const begin = frames[0].time
  const count = Math.floor((frames.at(-1).time - begin) * FPS)
  // The picture is from the last step, as that shows the most. It's what is there without the clip.
  const pictured = Math.floor(count * 0.92)

  let shown = 0
  const make = async (i) => {
    const time = begin + i / FPS
    while (shown + 1 < frames.length && frames[shown + 1].time <= time) shown++
    const image = sharp(Buffer.from(frames[shown].data, 'base64'))
    const { width, height } = await image.metadata()
    const { x, y, scale } = frameAt(looks, time)
    const [w, h] = [Math.round(width / scale), Math.round(height / scale)]
    const left = Math.round(Math.min(width - w, Math.max(0, x * width - w / 2)))
    const top = Math.round(Math.min(height - h, Math.max(0, y * height - h / 2)))
    const toOut = ([px, py]) => [(((px / taken.width) * width - left) / w) * WIDTH, (((py / taken.height) * height - top) / h) * HEIGHT]
    const over = drawDark(taken, time, toOut, (width / taken.width / w) * WIDTH) + drawPointer(taken, time, toOut(pointerAt(taken, time)))
    const picture = await image.extract({ left, top, width: w, height: h }).resize(WIDTH, HEIGHT, { fit: 'fill' }).removeAlpha().raw().toBuffer()
    const raw = { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }
    const pixels = over ? await sharp(picture, raw).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${over}</svg>`) }]).removeAlpha().raw().toBuffer() : picture
    if (i === pictured) writeFileSync(`${path}.webp`, await sharp(pixels, raw).webp({ quality: 72 }).toBuffer())
    return pixels
  }
  for (let i = 0; i < count; i += AT_ONCE) {
    const some = await Promise.all(Array.from({ length: Math.min(AT_ONCE, count - i) }, (_, k) => make(i + k)))
    for (const pixels of some) if (!encoder.stdin.write(pixels)) await new Promise((resolve) => encoder.stdin.once('drain', resolve))
  }
  encoder.stdin.end()
  await done
  // Only now, so there's never half a clip.
  renameSync(`${path}.new.webm`, `${path}.webm`)
  return steps.map(({ time, text, key }, i) => ({ at: i ? Math.round((time - begin) * 10) / 10 : 0, text, ...(key ? { key } : {}) }))
}
