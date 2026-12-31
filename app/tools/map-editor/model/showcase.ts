import { weatherOr } from '../../control-panel/map3d/weathers'
import type { WeatherId } from '../../rust-files/climate'
import type { Vec3 } from '../format/world-file'
import { isPicture } from './logic'
import { FAR } from './ranges'
import { type Filed, type Folder, inOrder } from './showcase-folders'

/** Where the camera is and what it looks at, in the map's space, the degrees from the bottom of the picture to its top, and those it leans to the right. */
export interface CameraView {
  position: Vec3
  target: Vec3
  fov: number
  roll: number
}

/** Wind, water, fire and everything else that moves by itself stands still, `at` seconds into a stretch of time that begins at `from`. */
export interface Still {
  from: number
  at: number
}
/** How long that stretch is (s), and in which steps it can be gone through. Whoever pauses is in the middle of it. */
export const STILL = { seconds: 30, step: 0.1 }
export const stillNow = (now: number): Still => ({ from: Math.round((now - STILL.seconds / 2) * 10) / 10, at: STILL.seconds / 2 })

/** A view that is kept for a picture. */
export interface Shot extends CameraView, Filed {
  name: string
  hour: number
  /** Clear without one. */
  weather?: WeatherId
  /** What it looks like, small, as an address with the picture in it. */
  thumb: string
  still?: Still
  /** Its own, instead of those for all. */
  look?: Look
  mark?: Watermark
}

export interface Keyframe extends CameraView {
  thumb: string
}

/** One camera move of the video, from its first keyframe to its last. */
export interface Scene extends Filed {
  name: string
  hour: number
  /** Clear without one. */
  weather?: WeatherId
  seconds: number
  /** Starts and stops softly. */
  isEased: boolean
  keys: Keyframe[]
  /** Stays in the map, but not in the video. */
  isOff?: boolean
  /** Only the camera moves. */
  still?: Still
  /** Its own, instead of those for all. */
  look?: Look
  mark?: Watermark
}

export type Corner = 'top left' | 'top right' | 'bottom left' | 'bottom right' | 'middle'
export type Join = 'cut' | 'fade'

export interface Watermark {
  kind: 'none' | 'text' | 'logo'
  text: string
  corner: Corner
  /** Its height or width, as a part of the picture. */
  size: number
  opacity: number
  onPictures: boolean
  onVideo: boolean
}

export interface Outro {
  isOn: boolean
  seconds: number
  title: string
  line: string
  hasLogo: boolean
  /** Over the end of the last scene, darkened, instead of a plain colour. */
  isOverScene: boolean
  color: string
  background: string
}

/** What a real camera adds. Each is from 0, none of it, to 1. */
export interface Look {
  vignette: number
  /** The part of a frame's time that it is taken for. Only in videos. */
  motion: number
  /** How blurred things are that are closer than what is sharp, and those farther away. */
  near: number
  far: number
  /** What is sharp is what is in the middle, or `distance` in metres. */
  focus: 'middle' | 'distance'
  distance: number
}

/** Everything for the pictures and the video of a map. There is one in a map, and only the editor reads it. */
export interface ShowcaseData {
  /** In the order of their folders, as `inOrder` puts them. The same for the scenes, which are filmed in it. */
  shots: Shot[]
  scenes: Scene[]
  shotFolders: Folder[]
  sceneFolders: Folder[]
  pictures: { size: string; type: 'png' | 'jpg' }
  video: { size: string; fps: number; join: Join }
  /** For all shots and scenes that have none of their own. */
  look: Look
  /** The same for the watermark. */
  mark: Watermark
  outro: Outro
}
export type Showcase = { key: number; kind: 'showcase' } & ShowcaseData
/** By itself, so it isn't sent to others and kept again with every small change. */
export interface ShowcaseLogo {
  key: number
  kind: 'logo'
  /** A PNG as base64. */
  picture: string
}
export type ShowcaseFile = ShowcaseData & { logo?: string }

export interface PictureSize {
  id: string
  name: string
  width: number
  height: number
}

export const PICTURE_SIZES: PictureSize[] = [
  { id: 'hd', name: 'Full HD', width: 1920, height: 1080 },
  { id: 'qhd', name: '1440p', width: 2560, height: 1440 },
  { id: '4k', name: '4K', width: 3840, height: 2160 },
  { id: 'square', name: 'Square', width: 2048, height: 2048 },
  { id: 'portrait', name: 'Portrait', width: 1440, height: 2560 },
]
export const VIDEO_SIZES: PictureSize[] = [
  { id: 'hd', name: 'Full HD', width: 1920, height: 1080 },
  { id: 'qhd', name: '1440p', width: 2560, height: 1440 },
  { id: '4k', name: '4K', width: 3840, height: 2160 },
  { id: 'portrait', name: 'Full HD', width: 1080, height: 1920 },
  { id: 'portrait-qhd', name: '1440p', width: 1440, height: 2560 },
  { id: 'portrait-4k', name: '4K', width: 2160, height: 3840 },
  { id: 'square', name: 'Full HD', width: 1080, height: 1080 },
  { id: 'square-4k', name: '4K', width: 2160, height: 2160 },
]

export type Shape = 'wide' | 'vertical' | 'square'
export const SHAPES: { id: Shape; name: string; about: string }[] = [
  { id: 'wide', name: 'Wide', about: 'For store pages and YouTube' },
  { id: 'vertical', name: 'Vertical', about: 'For phones: TikTok, YouTube Shorts and Instagram Reels' },
  { id: 'square', name: 'Square', about: 'For posts between others' },
]
export const shapeOf = ({ width, height }: { width: number; height: number }): Shape => (width > height ? 'wide' : width < height ? 'vertical' : 'square')
/** The one of another shape that is as detailed, or the closest to it. */
export function sizeIn(shape: Shape, id: string) {
  const { width, height } = sizeOf(VIDEO_SIZES, id)
  const off = (x: PictureSize) => Math.abs(Math.min(x.width, x.height) - Math.min(width, height))
  return VIDEO_SIZES.filter((x) => shapeOf(x) === shape).reduce((best, x) => (off(x) < off(best) ? x : best))
}

/** Parts of the picture along its edges. */
export interface Edges {
  top: number
  right: number
  bottom: number
  left: number
}
/** What apps for vertical videos cover with names, buttons and captions. The most of TikTok, YouTube Shorts and Instagram Reels each. */
const COVERED: Edges = { top: 0.11, right: 0.112, bottom: 0.17, left: 0.056 }
export const coveredOf = (size: { width: number; height: number }) => (shapeOf(size) === 'vertical' ? COVERED : null)
export const sizeOf = (sizes: PictureSize[], id: string) => sizes.find((x) => x.id === id) ?? sizes[0]

export const CORNERS: Corner[] = ['top left', 'top right', 'bottom left', 'bottom right', 'middle']
/** The ends of their sliders. More than that can be typed, and is as good in a file. */
export const DISTANCE = { least: 1, most: 1000, typed: { least: 1, most: FAR } }
export const ROLL = { least: -90, most: 90, typed: { least: -180, most: 180 } }
export const FOV = { least: 10, most: 100, usual: 50, typed: { least: 1, most: 150 } }
export const SECONDS = { least: 1, most: 30, usual: 5, typed: { least: 0.5, most: 600 } }
export const OUTRO_SECONDS = { least: 1, most: 15, typed: { least: 0.5, most: 600 } }
export const MARK_SIZE = { least: 0.01, most: 0.5, typed: { least: 0.01, most: 1 } }

export const newShowcase = (): ShowcaseData => ({
  shots: [],
  scenes: [],
  shotFolders: [],
  sceneFolders: [],
  pictures: { size: '4k', type: 'png' },
  video: { size: 'hd', fps: 60, join: 'cut' },
  look: { vignette: 0.2, motion: 0.3, near: 0.3, far: 0.3, focus: 'middle', distance: 50 },
  mark: { kind: 'none', text: '', corner: 'bottom right', size: 0.05, opacity: 0.8, onPictures: true, onVideo: true },
  outro: { isOn: true, seconds: 4, title: '', line: '', hasLogo: true, isOverScene: true, color: '#ffffff', background: '#15160f' },
})

export const showcaseIn = (items: Iterable<{ kind: string }>) => [...items].find((x): x is Showcase => x.kind === 'showcase') ?? null
export const logoIn = (items: Iterable<{ kind: string }>) => [...items].find((x): x is ShowcaseLogo => x.kind === 'logo') ?? null

export const nextId = (list: { id: number }[]) => list.reduce((most, x) => Math.max(most, x.id), 0) + 1
/** "Shot 3", or the next one that isn't taken. */
export function freeName(list: { name: string }[], word: string) {
  let number = list.length + 1
  while (list.some((x) => x.name === `${word} ${number}`)) number++
  return `${word} ${number}`
}

/** Those that are in the video. */
export const usedOf = (scenes: Scene[]) => scenes.filter((x) => !x.isOff && x.keys.length)

/** How long the whole video takes (s). */
export const lengthOf = ({ scenes, outro }: Pick<ShowcaseData, 'scenes' | 'outro'>) => usedOf(scenes).reduce((sum, x) => sum + x.seconds, 0) + (outro.isOn ? outro.seconds : 0)

const round = (value: number, by: number) => Math.round(value * by) / by
const roundView = <T extends CameraView>(view: T): T => ({ ...view, position: view.position.map((x) => round(x, 1000)) as Vec3, target: view.target.map((x) => round(x, 1000)) as Vec3, fov: round(view.fov, 100), roll: round(view.roll, 100) })

export function showcaseFile({ shots, scenes, shotFolders, sceneFolders, pictures, video, look, mark, outro }: ShowcaseData): ShowcaseFile {
  return { shots: shots.map(roundView), scenes: scenes.map((x) => ({ ...x, keys: x.keys.map(roundView) })), shotFolders, sceneFolders, pictures, video, look, mark, outro }
}

const isPlace = (x: unknown): x is Vec3 => Array.isArray(x) && x.length === 3 && x.every(Number.isFinite)
const number = (x: unknown, least: number, most: number, otherwise: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(most, Math.max(least, x)) : otherwise)
const text = (x: unknown, most = 200) => (typeof x === 'string' ? x.slice(0, most) : '')
const listOf = (x: unknown): any[] => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') : [])
const thumbOf = (x: unknown) => (typeof x === 'string' && /^data:image\/jpeg;base64,[\w+/]+=*$/.test(x) ? x : '')
const oneOf = <T>(x: unknown, all: readonly T[], otherwise: T) => (all.includes(x as T) ? (x as T) : otherwise)
const colorOf = (x: unknown, otherwise: string) => (typeof x === 'string' && /^#[\da-f]{6}$/i.test(x) ? x : otherwise)
const yesOr = (x: unknown, otherwise: boolean) => (typeof x === 'boolean' ? x : otherwise)
const viewOf = (x: any): CameraView[] => (isPlace(x.position) && isPlace(x.target) ? [{ position: x.position, target: x.target, fov: number(x.fov, FOV.typed.least, FOV.typed.most, FOV.usual), roll: number(x.roll, ROLL.typed.least, ROLL.typed.most, 0) }] : [])

function lookOf(x: any, usual: Look): Look {
  // Maps from before had one blur for both.
  return { vignette: number(x?.vignette, 0, 1, usual.vignette), motion: number(x?.motion, 0, 1, usual.motion), near: number(x?.near ?? x?.depth, 0, 1, usual.near), far: number(x?.far ?? x?.depth, 0, 1, usual.far), focus: oneOf(x?.focus, ['middle', 'distance'] as const, usual.focus), distance: number(x?.distance, DISTANCE.typed.least, DISTANCE.typed.most, usual.distance) }
}

/** The watermark that a shot or scene has, or without one, that is usual. Its kind is none when there is nothing to show. */
export function markOf({ mark }: Pick<ShowcaseData, 'mark'>, item: Shot | Scene | null | undefined, isVideo: boolean): Watermark {
  return item?.mark ?? ((isVideo ? mark.onVideo : mark.onPictures) ? mark : { ...mark, kind: 'none' })
}

/** The folders with new numbers, and which of them something is in. */
function foldersOf(x: unknown) {
  const all = listOf(x)
  const folders: Folder[] = all.map((one, i) => ({ id: i + 1, name: text(one.name, 60) || `Folder ${i + 1}` }))
  const idOf = (folder: unknown) => all.findIndex((one) => one.id === folder && folder !== undefined) + 1
  return { folders, placeOf: (item: any): { folder?: number } => (idOf(item.folder) ? { folder: idOf(item.folder) } : {}) }
}

/** Reads what a map file says, which anybody may have written. */
export function readShowcase(file: unknown): { data: ShowcaseData; logo: string | null } | null {
  if (!file || typeof file !== 'object') return null
  const { shots, scenes, pictures = {}, video = {}, look, mark = {}, outro = {}, logo } = file as Record<string, any>
  const usual = newShowcase()
  const all = lookOf(look, usual.look)
  // Maps from before had no folders.
  const ofShots = foldersOf((file as Record<string, any>).shotFolders)
  const ofScenes = foldersOf((file as Record<string, any>).sceneFolders)
  const ofItsOwn = (x: any) => ({
    ...(weatherOr(x.weather) !== 'clear' ? { weather: weatherOr(x.weather) } : {}),
    ...(Number.isFinite(x.still?.from) && Number.isFinite(x.still?.at) ? { still: { from: number(x.still.from, -1e6, 1e6, 0), at: number(x.still.at, 0, STILL.seconds, 0) } } : {}),
    ...(x.look && typeof x.look === 'object' ? { look: lookOf(x.look, all) } : {}),
    ...(x.mark && typeof x.mark === 'object' ? { mark: { ...readBrand({ mark: x.mark }).mark, onPictures: true, onVideo: true } } : {}),
  })
  return {
    logo: isPicture(logo) ? logo : null,
    data: {
      shotFolders: ofShots.folders,
      sceneFolders: ofScenes.folders,
      shots: inOrder(listOf(shots).flatMap((x) => viewOf(x).map((view, i) => ({ ...view, id: i, name: text(x.name, 60), hour: number(x.hour, 0, 24, 11), thumb: thumbOf(x.thumb), ...ofShots.placeOf(x), ...ofItsOwn(x) }))).map((x, i) => ({ ...x, id: i + 1 })), ofShots.folders),
      scenes: inOrder(listOf(scenes).map((x, i) => ({
        id: i + 1,
        name: text(x.name, 60),
        hour: number(x.hour, 0, 24, 11),
        seconds: number(x.seconds, SECONDS.typed.least, SECONDS.typed.most, SECONDS.usual),
        isEased: yesOr(x.isEased, true),
        keys: listOf(x.keys).flatMap((key) => viewOf(key).map((view) => ({ ...view, thumb: thumbOf(key.thumb) }))),
        ...(x.isOff === true ? { isOff: true } : {}),
        ...ofScenes.placeOf(x),
        ...ofItsOwn(x),
      })), ofScenes.folders),
      pictures: { size: sizeOf(PICTURE_SIZES, pictures?.size ?? usual.pictures.size).id, type: oneOf(pictures?.type, ['png', 'jpg'] as const, 'png') },
      video: { size: sizeOf(VIDEO_SIZES, video?.size).id, fps: oneOf(video?.fps, [30, 60], 60), join: oneOf(video?.join, ['cut', 'fade'] as const, 'cut') },
      look: all,
      ...readBrand({ mark, outro }),
    },
  }
}

/** The same for what was kept in the browser. */
export function readBrand(brand: any): Pick<ShowcaseData, 'mark' | 'outro'> {
  const { mark: usualMark, outro: usualOutro } = newShowcase()
  const mark = brand?.mark ?? {}
  const outro = brand?.outro ?? {}
  return {
    mark: { kind: oneOf(mark.kind, ['none', 'text', 'logo'] as const, 'none'), text: text(mark.text), corner: oneOf(mark.corner, CORNERS, usualMark.corner), size: number(mark.size, MARK_SIZE.typed.least, MARK_SIZE.typed.most, usualMark.size), opacity: number(mark.opacity, 0.05, 1, usualMark.opacity), onPictures: yesOr(mark.onPictures, true), onVideo: yesOr(mark.onVideo, true) },
    outro: { isOn: yesOr(outro.isOn, true), seconds: number(outro.seconds, OUTRO_SECONDS.typed.least, OUTRO_SECONDS.typed.most, usualOutro.seconds), title: text(outro.title), line: text(outro.line), hasLogo: yesOr(outro.hasLogo, true), isOverScene: yesOr(outro.isOverScene, true), color: colorOf(outro.color, usualOutro.color), background: colorOf(outro.background, usualOutro.background) },
  }
}
