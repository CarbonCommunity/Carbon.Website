import { type InjectionKey, type Ref, shallowReactive, type ShallowRef } from 'vue'
import type { MapSettings } from '../../control-panel/map3d/settings'
import type { WeatherId } from '../../rust-files/climate'
import type { AssetClient } from '../../rust-files/client'
import type { Studio } from '../render/studio'
import { type CameraView, FOV, type Look, type Scene, type Shot, type ShowcaseData, type Still } from './showcase'

export type RenderQuality = 'low' | 'medium' | 'high'

/** Pictures of these views, or the video. */
export type ShowcaseJob = { kind: 'pictures'; shots: Shot[] } | { kind: 'video'; scenes: Scene[]; /** Of the folder, if it is only about one. */ name?: string }

/** The camera for pictures and videos. `frame.part` is how much of the height of the canvas the picture gets, and `size` how large the file will be. */
export const newShowcaseState = () => shallowReactive({
  /** What the panel shows: what is saved with the shot or scene that is picked, what goes for all of them, or the files. */
  tab: 'item' as 'item' | 'all' | 'file',
  shot: null as number | null,
  scene: null as number | null,
  fov: FOV.usual,
  /** How the camera leans to the right (degrees). */
  roll: 0,
  /** The moment at which everything that moves by itself stands still. */
  still: null as Still | null,
  frame: { part: 1 },
  size: { width: 1920, height: 1080 },
  isPlaying: false,
  /** What of all of them is worked on. */
  shared: 'look' as 'look' | 'mark' | 'outro',
  /** The keyframe of the scene that was looked at last. */
  key: 0,
  /** Picked with the one whose settings are shown, that one too. */
  marked: new Set<number>() as ReadonlySet<number>,
  /** The folders that are shut, by map, kind and number. */
  folded: new Set<string>() as ReadonlySet<string>,
  /** The camera isn't where the shot or the keyframe has it anymore. */
  isAway: false,
  /** Goes up when the small picture of the shot is older than its settings. */
  stale: 0,
  /** Whether the strip with all of them can be seen. */
  hasStrip: false,
  /** How far into the outro what plays is (s), and how black a fade makes it. */
  outroAt: null as number | null, dark: 0,
  /** What blurs the picture and darkens its corners: that of the shot or scene that is worked on, or of the scene that plays. And how many frames a second the video has. */
  look: null as Look | null,
  playing: null as Scene | null,
  /** The scenes are shown, and not the shots. */
  isVideo: false,
  fps: 60,
  /** Colors what isn't sharp in the view, and how far away it is sharp right now (m). */
  showsFocus: false,
  sharpAt: 0,
  /** Shows what apps cover of a vertical video. */
  hasGuide: true,
  /** How good files are made. It is about this computer, so it isn't kept in the map. */
  quality: 'medium' as RenderQuality,
  /** What is being made into files, and how much of that is done. */
  job: null as ShowcaseJob | null, part: 0,
})
export type ShowcaseState = ReturnType<typeof newShowcaseState>

/** The shots, the scenes and what goes for all of them. The Map Editor has them in its map, and the 3D map of a server only in the page. */
export interface ShowcaseShelf {
  data: Readonly<Ref<ShowcaseData>>
  /** A picture as base64. */
  logo: Readonly<Ref<string | null>>
  /** Of the map. */
  name: Readonly<Ref<string>>
  /** Tells maps apart. */
  key: Readonly<Ref<string>>
  /** Changes by the same series are one step to undo. */
  set: (name: string, change: Partial<ShowcaseData>, series?: string) => void
  setLogo: (picture: string | null) => void
  /** Only where nothing else keeps them: how they get onto the disk and back. */
  files?: {
    save: () => void
    open: (file: File) => void
    /** What their names end with. */
    ending: string
  }
}

/** What goes on by itself on the map of a server: players, doors, shots, right now or in a demo. */
export interface Happening {
  /** From here on it stands still, but for `pass`. Files take longer to draw than what they show. */
  hold: () => Promise<void>
  /** Gets everything there is around these views. */
  arrive: (way: CameraView[], signal: AbortSignal) => Promise<void>
  /** Before a video, so what moves is on its way already when it starts. */
  begin: () => Promise<void>
  /** So much time goes by (s). */
  pass: (seconds: number) => Promise<void>
  release: () => void
  /** Scenes begin to play on the screen, and end. */
  play: () => void
  stop: () => void
}

/** What the Showcase needs to know about the map it is on. */
export interface ShowcaseHost {
  showcase: ShowcaseState
  /** Whether it is open. */
  isShowcase: Readonly<Ref<boolean>>
  shelf: ShowcaseShelf
  /** Null while there is no 3D view. */
  studio: ShallowRef<Studio | null>
  view: { hour: number; weather: WeatherId; fog: boolean }
  graphics: MapSettings
  client: Readonly<Ref<AssetClient | null>>
  /** An AI takes a picture of the map, so nothing but the map is to be in it. */
  isPosing: Ref<boolean>
  happening?: Happening
}

export const showcaseKey: InjectionKey<ShowcaseHost> = Symbol('showcase')
