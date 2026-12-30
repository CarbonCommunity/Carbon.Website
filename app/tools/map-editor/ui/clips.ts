import CLIPS from './feature-clips'

export type ClipName = keyof typeof CLIPS

export interface Clip {
  /** Addresses of its first picture and of the video. */
  picture: string
  clip: string
  steps: {
    /** When it begins (s). */
    at: number
    text: string
    key?: string
  }[]
}

/** A short clip of the real editor that shows how to do something. */
export function clipOf(name: ClipName): Clip {
  const { version, steps } = CLIPS[name]
  return { picture: `/map-editor/${name}.webp?${version}`, clip: `/map-editor/${name}.webm?${version}`, steps }
}
