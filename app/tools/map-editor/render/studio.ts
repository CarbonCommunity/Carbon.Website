import * as THREE from 'three'
import { effectScope, nextTick, watch } from 'vue'
import { type FilmView, focalOf, type MapScene, type ViewerSettings } from '../../control-panel/map3d/render/map-scene'
import type { Navigation } from '../../control-panel/map3d/render/navigation'
import { QUALITY, viewerSettings } from '../../control-panel/map3d/settings'
import type { WeatherId } from '../../rust-files/climate'
import { skyAt } from '../../control-panel/map3d/world/places'
import type { Vec3 } from '../format/world-file'
import { drawMark, drawOutro, drawVignette, loadLetters, logoImage } from '../model/brand'
import { pathOf } from '../model/camera-path'
import { type CameraView, FOV, type Join, lengthOf, type Look, markOf, PICTURE_SIZES, type Scene, type Shot, type ShowcaseData, type Still, coveredOf, sizeOf, VIDEO_SIZES, usedOf } from '../model/showcase'
import type { Happening, RenderQuality, ShowcaseHost } from '../model/showcase-host'
import { startVideo } from './video-file'

/**
 * Better than Max: nobody waits for the next frame. Detail levels switch `stretch` times as far away as in the game, and
 * what would be less than `least` pixels high is left out, both in a 4K picture with a usual lens. Textures are never larger
 * than they show. What still needs more memory than there is gets the next one, for the whole scene, so the steps are small.
 */
const BEST = [
  { stretch: 20, least: 2, textureSize: 8192 },
  { stretch: 12, least: 3, textureSize: 4096 },
  { stretch: 8, least: 4, textureSize: 4096 },
  { stretch: 5, least: 5, textureSize: 2048 },
  { stretch: 3.5, least: 7, textureSize: 2048 },
  { stretch: 2.4, least: 9, textureSize: 1024 },
  { stretch: 1.8, least: 12, textureSize: 512 },
]
/** That 4K picture: so many pixels for a metre from a metre away. Closer lenses and larger pictures show more. */
const USUAL_FOCAL = 2000
/** Of the scene's settings, 1 draws things up to this many times their radius away. */
const DETAIL_UNIT = 160
/** The other end of the largest map, from high up (m). */
const VIEW_DISTANCE = 20_000

function settingsFor({ stretch, least, textureSize }: (typeof BEST)[number], focal: number) {
  return { ...QUALITY.at(-1)!.values, environmentVolumes: true, gameDistances: false, frameGoal: 0, viewDistance: VIEW_DISTANCE, textureSize, stretch: Math.max(1.6, (stretch * focal) / USUAL_FOCAL), detail: (focal * 2) / least / DETAIL_UNIT }
}

/** Where in the list above each quality begins, how much of the usual memory it takes, and how often a picture and a frame of a video are drawn. */
interface Level {
  from: number
  memory: number
  passes: number
  framePasses: number
  /** Goes on after this long without what isn't there yet (ms). */
  most?: number
}
const LEVELS: Record<RenderQuality, Level> = {
  low: { from: 5, memory: 0.5, passes: 24, framePasses: 2 },
  medium: { from: 3, memory: 1, passes: 32, framePasses: 3 },
  high: { from: 0, memory: 2, passes: 48, framePasses: 3 },
}
/** For a look at a place that nobody keeps. */
const GLANCE: Level = { from: 5, memory: 0.5, passes: 12, framePasses: 2, most: 25_000 }
const PLAIN_LOOK: Look = { vignette: 0, motion: 0, near: 0, far: 0, focus: 'middle', distance: 0 }
/** While it loads, what is there already is drawn this often (ms), but never for more than one part in so many of the time. */
const LOOK_EVERY = 1200
const LOOK_SHARE = 8
/** The way of a scene is looked at in so many places. */
const PLACES = 240
/** Everything in view has to be there first. After this long it goes on without (ms). */
const OPENING_MOST = 240_000
/** So long for a map that was just opened to say what is on it (ms). */
const LISTING_MOST = 60_000
/** Light, fog and shadows follow the camera a moment later, so it always takes this long (ms). */
const OPENING_LEAST = 1600
/** So often in a row nothing more came in. */
const CALM = 10
/** The same for each frame of a video, which finds most of it there. */
const FRAME_MOST = 1500
const FADE = 0.45
const THUMB = 192

export interface FilmProgress {
  text: string
  /** How much of it is drawn, from 0 to 1. */
  part: number
  /** While a scene is being loaded: how far that is, and in words. */
  loading?: Loading
  /** Scenes that still have to be loaded, with this one. */
  toLoad: number
}

export interface Loading {
  part: number
  text: string
  /** Something people should know about it. */
  note: string
}
type OnLoading = (loading: Loading, canvas?: HTMLCanvasElement) => void

export interface MadeFile {
  /** Not all of what the quality asks for fit into the memory. */
  isReduced: boolean
  name: string
  blob: Blob
  width: number
  height: number
}

/** How far all of the depth of field spreads things, as a part of the picture's height. */
const SPREAD = 0.02
/** So many blurred pictures make a frame of a video. */
const BLURRED = 3
/** How long the focus takes to follow (s). */
const PULL = 0.35

/** The places at the beginning and the end of taking one frame of a scene. */
function wayAt(path: (part: number) => CameraView, second: number, seconds: number, { motion }: Look, fps: number): [CameraView, CameraView] | null {
  if (!motion) return null
  const half = motion / fps / 2
  return [path((second - half) / seconds), path((second + half) / seconds)]
}

/** What goes on the pictures besides the map. */
interface Brand {
  logo: string | null
  /** Of the map, where no other name is given. */
  name: string
}

/** How black the picture is at a time of a scene that fades in, and out unless it goes on. */
const darkness = (second: number, seconds: number, goesOn: boolean) => 1 - Math.max(0, Math.min(1, second / FADE, goesOn ? 1 : (seconds - second) / FADE))

const flipped = ([x, y, z]: Vec3): Vec3 => [x, y, -z]
const fileName = (...parts: string[]) => parts.map((x) => x.trim().replace(/[\\/:*?"<>|]+/g, '-')).filter(Boolean).join(' - ') || 'map'

/** The next turn of the page, also while it is in the background, where timers only come once a second. */
const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel()
const waiting: (() => void)[] = []
if (channel) channel.port1.onmessage = () => waiting.shift()?.()
const breathe = () => new Promise<void>((resolve) => (waiting.push(resolve), channel!.port2.postMessage(0)))

/** The camera for pictures and videos of the map: where it is now, what a move looks like, and the files. */
export class Studio {
  private readonly scope = effectScope()
  private onDrawn: (() => void) | null = null
  private isPlaying = false
  private isSnapping = false

  constructor(
    private readonly scene: MapScene,
    private readonly navigation: Navigation,
    private readonly host: ShowcaseHost
  ) {
    const { showcase, isShowcase, view } = host
    this.scope.run(() => {
      let usual: Pick<Shot, 'hour' | 'weather'> | null = null
      // The time of day and the weather are a part of each shot. What was set for editing comes back after.
      watch(isShowcase, (isOn) => {
        if (isOn) usual = { hour: view.hour, weather: view.weather }
        else if (usual) {
          Object.assign(view, usual)
          usual = null
        }
      }, { immediate: true })
      // Going to other settings shows those instead.
      watch([() => showcase.tab, () => showcase.shared], this.stop)
      watch([isShowcase, () => showcase.frame, () => showcase.look, () => showcase.showsFocus], () => this.setLook(null))
      watch([isShowcase, () => showcase.roll], () => {
        if (!this.isPlaying) scene.setRoll(isShowcase.value ? showcase.roll : 0)
      })
      watch([isShowcase, () => showcase.still], () => (scene.still = isShowcase.value ? showcase.still : null))
      watch([isShowcase, () => showcase.fov, () => showcase.frame], () => {
        if (!isShowcase.value) this.stop()
        if (!this.isPlaying) scene.setLens(isShowcase.value ? this.widened(showcase.fov) : null)
      })
    })
  }

  /** The angle of the whole canvas, so that this one is what the frame in it shows. */
  private widened(fov: number) {
    const { part } = this.host.showcase.frame
    return 2 * THREE.MathUtils.RAD2DEG * Math.atan(Math.tan((fov * THREE.MathUtils.DEG2RAD) / 2) / part)
  }

  /** Shows the blur in the view. The frame is only a part of that. */
  private setLook(way: [CameraView, CameraView] | null, look = this.host.showcase.look) {
    const { showcase, isShowcase } = this.host
    const { frame } = showcase
    if (!isShowcase.value || !look) return this.scene.setBlur(null)
    this.scene.setBlur({
      near: look.near * SPREAD,
      far: look.far * SPREAD,
      focus: look.focus === 'middle' ? null : look.distance,
      pull: 0.12,
      part: frame.part,
      guide: showcase.showsFocus && !this.isSnapping,
      way: way && (way.map((x) => ({ ...filmView(x), fov: this.widened(x.fov) })) as [FilmView, FilmView]),
    })
  }

  /** Where the camera is right now. */
  get here(): CameraView {
    const { camera, controls } = this.scene
    return { position: flipped(camera.position.toArray()), target: flipped(controls.target.toArray()), fov: this.host.showcase.fov, roll: this.host.showcase.roll }
  }

  /** It's still on its way to a shot. */
  get isGoing() {
    return this.scene.isOnItsWay
  }

  /** The time wind and everything else that moves by itself is at (s). */
  get now() {
    return this.scene.now
  }

  /** The height of the land or the sea. */
  heightAt = (x: number, z: number) => this.scene.field?.surfaceAt(x, z) ?? 0

  /** Flies there. */
  go({ position, target, fov, roll }: CameraView, { hour, weather = 'clear', still = null }: { hour: number; weather?: WeatherId; still?: Still | null }) {
    this.stop()
    Object.assign(this.host.showcase, { fov, roll, still })
    Object.assign(this.host.view, { hour, weather })
    // As in its picture: the ground isn't still drying from what was there before.
    this.scene.setWeather(weather, true)
    this.navigation.goTo({ position: flipped(position), target: flipped(target) })
  }

  /** Call when a frame is on the canvas. */
  drawn() {
    const { showcase } = this.host
    if (showcase.showsFocus) showcase.sharpAt = Number(this.scene.sharpAt.toPrecision(3))
    this.onDrawn?.()
    this.onDrawn = null
  }

  /** What is in the frame right now, small. Empty when nothing is drawn. */
  snap(): Promise<string> {
    const { frame, size } = this.host.showcase
    return new Promise((resolve) => {
      // Without the colors of the focus guide.
      this.isSnapping = true
      this.setLook(null)
      const done = () => {
        this.isSnapping = false
        this.setLook(null)
      }
      const timer = setTimeout(() => ((this.onDrawn = null), done(), resolve('')), 1000)
      this.onDrawn = () => {
        clearTimeout(timer)
        done()
        const from = this.scene.renderer.domElement
        const aspect = size.width / size.height
        const height = from.height * frame.part
        const width = height * aspect
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(aspect > 1 ? THUMB : THUMB * aspect)
        canvas.height = Math.round(canvas.width / aspect)
        const context = canvas.getContext('2d')!
        context.imageSmoothingQuality = 'high'
        context.drawImage(from, (from.width - width) / 2, (from.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.72))
      }
    })
  }

  // ---------- Watching a move ----------

  /** Shows scenes one after the other, with `rest` seconds more at the end for the outro. `usual` is for those without a look of their own. */
  play(scenes: Scene[], usual: Look, join: Join = 'cut', rest = 0) {
    this.stop()
    const { showcase, view } = this.host
    const parts = scenes.filter((x) => x.keys.length).map((x) => ({ ...x, path: pathOf(x) }))
    if (!parts.length) return
    const all = parts.reduce((sum, x) => sum + x.seconds, 0)
    let second = 0
    this.scene.halt()
    showcase.isPlaying = this.isPlaying = true
    this.host.happening?.play()
    const canvas = this.scene.renderer.domElement
    canvas.addEventListener('pointerdown', this.stop, true)
    canvas.addEventListener('wheel', this.stop, true)
    this.scene.ride = (dt) => {
      let at = Math.min(second, all)
      let i = 0
      while (i < parts.length - 1 && at >= parts[i].seconds) at -= parts[i++].seconds
      const here = parts[i].path(at / parts[i].seconds)
      const look = parts[i].look ?? usual
      showcase.playing = parts[i]
      this.setLook(wayAt(parts[i].path, at, parts[i].seconds, look, showcase.fps), look)
      if (view.hour !== parts[i].hour) view.hour = parts[i].hour
      const { weather = 'clear' } = parts[i]
      if (view.weather !== weather) {
        // A cut, as in the video.
        this.scene.setWeather(weather, true)
        view.weather = weather
      }
      showcase.still = parts[i].still ?? null
      showcase.fov = here.fov
      showcase.roll = here.roll
      showcase.dark = join === 'fade' ? darkness(at, parts[i].seconds, i === parts.length - 1 && rest > 0) : 0
      showcase.outroAt = rest && second > all ? second - all : null
      this.scene.look({ position: flipped(here.position), target: flipped(here.target), fov: this.widened(here.fov), roll: here.roll })
      if (second > all + rest) this.stop()
      second += dt
    }
  }

  readonly stop = () => {
    if (!this.isPlaying) return
    const { showcase } = this.host
    const canvas = this.scene.renderer.domElement
    canvas.removeEventListener('pointerdown', this.stop, true)
    canvas.removeEventListener('wheel', this.stop, true)
    this.scene.ride = null
    this.host.happening?.stop()
    showcase.playing = null
    this.setLook(null)
    this.isPlaying = showcase.isPlaying = false
    showcase.outroAt = null
    showcase.dark = 0
    showcase.fov = Math.min(FOV.typed.most, Math.max(FOV.typed.least, showcase.fov))
    showcase.roll = Math.round(showcase.roll)
    const isShown = this.host.isShowcase.value
    this.scene.setLens(isShown ? this.widened(showcase.fov) : null)
    this.scene.setRoll(isShown ? showcase.roll : 0)
  }

  // ---------- Files ----------

  /** Has the scene draw for a file, and puts everything back after. */
  private async film<T>(width: number, height: number, signal: AbortSignal, run: (camera: FilmCamera) => Promise<T>, level = LEVELS[this.host.showcase.quality]): Promise<T> {
    const { scene, host } = this
    this.stop()
    const most = scene.renderer.capabilities.maxTextureSize
    if (Math.max(width, height) > most) throw new Error('The graphics card can’t draw pictures that large.')
    // Right after a map was opened, its objects aren't known yet, and it would look finished without them.
    const start = performance.now()
    while (host.client.value && !scene.loader?.isListed && performance.now() - start < LISTING_MOST) {
      signal.throwIfAborted()
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const usual = viewerSettings({ ...host.graphics, fog: host.view.fog })
    const settingsAt = (quality: number, fov: number): ViewerSettings => ({ ...usual, ...settingsFor(BEST[quality], focalOf(height, fov)) })
    try {
      await host.happening?.hold()
      signal.throwIfAborted()
      scene.beginFilming(width, height, settingsAt(level.from, FOV.usual))
      return await run(new FilmCamera(scene, signal, settingsAt, level, host.happening))
    } finally {
      if (!scene.renderer.getContext().isContextLost()) {
        scene.endFilming()
        this.setLook(null)
        const { sun, moon } = skyAt(host.view.hour)
        scene.setTime(sun, moon, host.view.hour)
        scene.setWeather(host.view.weather, true)
        scene.still = host.isShowcase.value ? host.showcase.still : null
      }
      host.happening?.release()
    }
  }

  /** Lays what is on the screen over it, for as long as something else is drawn there. */
  private cover() {
    const { domElement: canvas } = this.scene.renderer
    this.scene.drawAgain()
    const cover = canvasOf(canvas.width, canvas.height)
    cover.context.drawImage(canvas, 0, 0)
    cover.canvas.className = 'map-editor-cover'
    canvas.after(cover.canvas)
    return cover.canvas
  }

  /** One picture for an AI that works on the map: quick rather than perfect. Whoever sits in front of the screen goes on seeing what they saw. */
  async glance(view: CameraView, hour: number, width: number, height: number): Promise<{ picture: Blob; isWhole: boolean }> {
    const { host, scene } = this
    const cover = this.cover()
    host.isPosing.value = true
    try {
      // What only helps editing isn't in it.
      await nextTick()
      const { canvas, context } = canvasOf(width, height)
      const isWhole = await this.film(width, height, new AbortController().signal, async (camera) => {
        camera.setHour(hour)
        await camera.arrive([view], () => {})
        for (let pass = 0; pass < camera.level.passes; pass++) await camera.draw(view, 0)
        const isWhole = scene.isSettled
        camera.copy(view, context, PLAIN_LOOK, null, null)
        return isWhole
      }, GLANCE)
      const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      if (!picture) throw new Error('The browser couldn’t make a picture of this size.')
      return { picture, isWhole }
    } finally {
      host.isPosing.value = false
      // Until the view is drawn again. A window that can't be seen gets no frames.
      const next = () => new Promise((resolve) => (requestAnimationFrame(resolve), setTimeout(resolve, 150)))
      void next().then(next).then(() => cover.remove())
    }
  }

  async pictures(shots: Shot[], data: ShowcaseData, brand: Brand, signal: AbortSignal, onProgress: (progress: FilmProgress, canvas?: HTMLCanvasElement) => void, onMade: (file: MadeFile) => void) {
    const { pictures } = data
    const { width, height } = sizeOf(PICTURE_SIZES, pictures.size)
    await loadLetters(...shots.map((x) => markOf(data, x, false).text), brand.name)
    const logo = await logoImage(brand.logo)
    const { canvas, context } = canvasOf(width, height)
    await this.film(width, height, signal, async (camera) => {
      for (const [i, shot] of shots.entries()) {
        const text = shots.length > 1 ? `${shot.name}, ${i + 1} of ${shots.length}` : shot.name
        const toLoad = shots.length - i
        camera.setHour(shot.hour)
        this.scene.setWeather(shot.weather ?? 'clear', true)
        this.scene.still = shot.still ?? null
        await camera.arrive([shot], (loading, canvas) => onProgress({ text, part: i / shots.length, loading, toLoad }, canvas))
        const { passes } = camera.level
        const look = shot.look ?? data.look
        for (let pass = 0; pass < passes; pass++) {
          await camera.draw(shot, 0)
          onProgress({ text, part: (i + pass / passes) / shots.length, toLoad: toLoad - 1 })
        }
        // Drawn once more, as the page did something else since.
        camera.copy(shot, context, look, null, null)
        drawVignette(context, width, height, look.vignette)
        drawMark(context, width, height, markOf(data, shot, false), logo, brand.name)
        onProgress({ text, part: (i + 1) / shots.length, toLoad: toLoad - 1 }, canvas)
        const type = pictures.type === 'png' ? 'image/png' : 'image/jpeg'
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.95))
        if (!blob) throw new Error('The browser couldn’t make a picture of this size.')
        const folder = data.shotFolders.find((x) => x.id === shot.folder)?.name ?? ''
        onMade({ name: `${fileName(brand.name, folder, shot.name)}.${pictures.type}`, blob, width, height, isReduced: camera.isReduced })
      }
    })
  }

  async video(data: ShowcaseData, brand: Brand, signal: AbortSignal, onProgress: (progress: FilmProgress, canvas?: HTMLCanvasElement) => void, name = ''): Promise<MadeFile> {
    const { width, height } = sizeOf(VIDEO_SIZES, data.video.size)
    const { fps, join } = data.video
    const { outro } = data
    await loadLetters(...usedOf(data.scenes).map((x) => markOf(data, x, true).text), outro.title, outro.line, brand.name)
    const scenes = usedOf(data.scenes)
    const all = Math.round(lengthOf({ scenes, outro }) * fps)
    const logo = await logoImage(brand.logo)
    const { canvas, context } = canvasOf(width, height)
    const file = await startVideo(canvas, fps, all)
    let done = 0
    let last: HTMLCanvasElement | null = null
    let isReduced = false
    try {
      if (scenes.length) await this.film(width, height, signal, async (camera) => {
        await this.host.happening?.begin()
        for (const [i, scene] of scenes.entries()) {
          const path = pathOf(scene)
          const look = scene.look ?? data.look
          const count = Math.max(1, Math.round(scene.seconds * fps))
          const text = `${scene.name}, ${i + 1} of ${scenes.length}`
          const toLoad = scenes.length - i
          camera.setHour(scene.hour)
          this.scene.setWeather(scene.weather ?? 'clear', true)
          this.scene.still = scene.still ?? null
          await camera.arrive(Array.from({ length: PLACES + 1 }, (_, x) => path(x / PLACES)), (loading, canvas) => onProgress({ text, part: done / all, loading, toLoad }, canvas))
          for (let frame = 0; frame < count; frame++) {
            const view = path(count > 1 ? frame / (count - 1) : 0)
            if (frame || i) await this.host.happening?.pass(1 / fps)
            await camera.follow(view, frame ? 1 / fps : 0, look.near > 0 || look.far > 0 || look.motion > 0)
            const second = (frame / Math.max(1, count - 1)) * scene.seconds
            camera.copy(view, context, look, wayAt(path, second, scene.seconds, look, fps), frame ? 1 / fps : null)
            drawVignette(context, width, height, look.vignette)
            const isEnd = i === scenes.length - 1 && frame === count - 1
            if (isEnd && outro.isOn) (last = canvasOf(width, height).canvas).getContext('2d')!.drawImage(canvas, 0, 0)
            drawMark(context, width, height, markOf(data, scene, true), logo, brand.name, coveredOf({ width, height }))
            if (join === 'fade') {
              const dark = darkness(frame / fps, scene.seconds, i === scenes.length - 1 && outro.isOn)
              if (dark) {
                context.fillStyle = `rgb(0 0 0 / ${dark})`
                context.fillRect(0, 0, width, height)
              }
            }
            await file.add()
            isReduced = camera.isReduced
            onProgress({ text, part: ++done / all, toLoad: toLoad - 1 }, canvas)
          }
        }
      })
      if (outro.isOn) for (let frame = 0; frame < Math.round(outro.seconds * fps); frame++) {
        signal.throwIfAborted()
        drawOutro(context, width, height, outro, logo, brand.name, frame / fps, last)
        await file.add()
        onProgress({ text: 'Outro', part: Math.min(1, ++done / all), toLoad: 0 }, canvas)
        if (frame % 4 === 0) await breathe()
      }
      const { blob, ending } = await file.finish()
      return { name: `${fileName(brand.name, name)}.${ending}`, blob, width, height, isReduced }
    } catch (ex) {
      await file.cancel().catch(() => {})
      throw ex
    }
  }

  dispose() {
    this.stop()
    this.scope.stop()
  }
}

function canvasOf(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  return { canvas, context: canvas.getContext('2d', { alpha: false })! }
}

const filmView = ({ position, target, fov, roll }: CameraView): FilmView => ({ position: flipped(position), target: flipped(target), fov, roll })

/** Takes its time with every picture. */
class FilmCamera {
  private readonly pixel = new Uint8Array(4)
  private quality: number

  constructor(
    private readonly scene: MapScene,
    private readonly signal: AbortSignal,
    /** For one of the list, and the closest lens (degrees). */
    private readonly settingsAt: (quality: number, fov: number) => ViewerSettings,
    readonly level: Level,
    private readonly happening?: Happening
  ) {
    this.quality = level.from
  }

  get isReduced() {
    return this.quality > this.level.from
  }

  setHour(hour: number) {
    const { sun, moon } = skyAt(hour)
    this.scene.setTime(sun, moon, hour)
  }

  /** Draws it, and lets the page do what waits, like putting in what was read. */
  async draw(view: CameraView, seconds: number, isBlind = false, onDrawn?: (canvas: HTMLCanvasElement) => void) {
    this.scene.film(filmView(view), seconds, isBlind)
    const gl = this.scene.renderer.getContext()
    // Waits for the graphics card, or its work would pile up.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel)
    if (gl.isContextLost()) throw new Error('The graphics card gave up on it. Reload the page and try a smaller size.')
    // It is gone after that.
    onDrawn?.(this.scene.renderer.domElement)
    await breathe()
    this.signal.throwIfAborted()
  }

  /** After a cut: waits until everything is there that shows anywhere on the way, so nothing comes in later. */
  async arrive(way: CameraView[], onLoading: OnLoading) {
    const view = way[0]
    const fov = Math.min(...way.map((x) => x.fov))
    let note = ''
    if (this.happening) {
      onLoading({ part: 0, text: 'Looking for everything in view', note })
      await this.happening.arrive(way, this.signal)
    }
    // What the last scene had no room for won't fit for this one either.
    for (; ; this.quality++) {
      const isLast = this.quality === BEST.length - 1
      this.scene.setStage(way.map(filmView), this.settingsAt(this.quality, fov), this.level.memory)
      await this.settle(view, (loading, canvas) => onLoading({ ...loading, note }, canvas), !isLast)
      if (isLast || !this.scene.isShortOfMemory) break
      note = 'Not all of it fits into the memory, so things far away get simpler.'
    }
    // They are drawn anew when something comes in, but not at once.
    this.scene.environment.redrawShadows()
    for (let pass = 0; pass < CALM; pass++) await this.draw(view, 0.05)
  }

  private async settle(view: CameraView, onLoading: OnLoading, canGiveUp: boolean) {
    const start = performance.now()
    const { done: before } = this.scene.load ?? { done: 0 }
    let part = 0
    let next = 0
    const tell = (canvas?: HTMLCanvasElement) => {
      const { load } = this.scene
      if (!load) return onLoading({ part: 0, text: 'Looking for everything in view', note: '' }, canvas)
      const done = load.done - before
      // More turns up on the way, but it never goes back.
      if (load.left || part) part = Math.max(part, done / Math.max(1, done + load.left))
      const text = load.left ? `Loading models and textures: ${done.toLocaleString('en-US')} done, ${load.left.toLocaleString('en-US')} to go` : 'Finishing textures, roads and grass'
      onLoading({ part: load.left ? part : 1, text, note: '' }, canvas)
    }
    let calm = 0
    let time = 0
    while (time < (this.level.most ?? OPENING_MOST) && (time < OPENING_LEAST || calm < CALM)) {
      // Drawing all of it for nobody to see would only hold up the loading.
      // Now and then they get to see how far it is.
      const now = performance.now()
      if (now >= next) {
        await this.draw(view, 0.2, false, tell)
        next = performance.now() + Math.max(LOOK_EVERY, (performance.now() - now) * LOOK_SHARE)
      } else {
        await this.draw(view, 0.2, !this.scene.isSettled)
        tell()
      }
      if (canGiveUp && this.scene.isShortOfMemory) return
      calm = this.scene.isSettled ? calm + 1 : 0
      time = performance.now() - start
    }
  }

  /** The next frame of a move. With `isBlurred`, `copy` draws it several times itself. */
  async follow(view: CameraView, seconds: number, isBlurred: boolean) {
    const start = performance.now()
    await this.draw(view, seconds)
    for (let pass = 2; pass < this.level.framePasses - (isBlurred ? BLURRED - 1 : 0) || (!this.scene.isSettled && performance.now() - start < FRAME_MOST); pass++) await this.draw(view, 0)
  }

  /** Draws it a last time, with what blurs it, and takes the picture before the page gets to do anything else. */
  copy(view: CameraView, context: CanvasRenderingContext2D, look: Look, way: [CameraView, CameraView] | null, sinceLast: number | null) {
    const blur = {
      near: look.near * SPREAD,
      far: look.far * SPREAD,
      focus: look.focus === 'middle' ? null : look.distance,
      // Right there after a cut.
      pull: sinceLast === null ? 1 : 1 - Math.exp(-sinceLast / PULL),
      part: 1,
      way: way && (way.map(filmView) as [FilmView, FilmView]),
    }
    // Edges between sharp and blurred things are only smooth in several pictures together.
    const count = blur.near || blur.far || way ? (sinceLast === null && !way ? 8 : BLURRED) : 1
    for (let i = 0; i < count; i++) {
      this.scene.setBlur(i ? { ...blur, pull: 0 } : blur)
      this.scene.film(filmView(view), 0)
      context.globalAlpha = 1 / (i + 1)
      context.drawImage(this.scene.renderer.domElement, 0, 0)
    }
    context.globalAlpha = 1
    this.scene.setBlur(null)
  }
}

