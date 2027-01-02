import type * as THREE from 'three'
import type { LiveVector } from '../../../server/live'
import { readVoice, VOICE_FRAME, type VoicePart } from '../../../server/voice-packet'
import { outputOf } from '../../../sound'
import { putEars } from '../render/spatial-sounds'

/** What browsers play Opus at. With the same rate here one piece goes on exactly where the one before ended. */
const RATE = 48_000
/** Someone is heard this long after it came (s), which is how far behind they are drawn too. The next piece is always there by then. */
const BEHIND = 0.17
/** More than this isn't kept for later (s). It comes all at once after the connection was stuck. */
const MOST_AHEAD = 0.7
/** Gaps up to so many frames are what got lost on the way. A larger one is someone who talked already before they were heard here. */
const MOST_LOST = 10
/** From farther away than this nobody is heard (m). In the game it's 100, but there the camera isn't up in the air. */
const RANGE = 220
/** As loud as it is at the microphone up to here (m), and then less and less. */
const CLOSE = 7
/** So many at once, those closest by. */
const MOST_SPEAKERS = 16
/** Who said nothing for this long is forgotten (ms), and the sign over them goes after this long. */
const FORGET_AFTER = 10_000
const SIGN_FOR = 450
/** What can't be decoded isn't tried again and again. */
const MOST_FAILURES = 3
/** Faster or slower than this nobody understands a word. */
const SPEEDS = { least: 0.5, most: 2 }

export const canPlayVoices = () => typeof AudioDecoder !== 'undefined' && typeof AudioContext !== 'undefined'

/** One of those who talk. */
class Speaker {
  heardAt = performance.now()
  failures = 0
  private decoder: AudioDecoder | null = null
  private readonly place: PannerNode
  private readonly playing = new Set<AudioBufferSourceNode>()
  /** How much they said so far (µs), and the number the next frame should have. */
  private said = 0
  private next = 0
  /** When the first thing they said would have been, in the time of the context (s). */
  private began: number | null = null

  constructor(
    private readonly context: AudioContext,
    private readonly speed: number
  ) {
    this.place = new PannerNode(context, { panningModel: 'HRTF', refDistance: CLOSE })
    this.place.connect(outputOf(context, 'voices'))
  }

  readonly take = (part: VoicePart) => {
    if (part.type === 'silence') this.said += part.time * 1000
    else if (part.type === 'end') this.next = 0
    else {
      const lost = part.count - this.next
      if (lost > 0 && lost <= MOST_LOST) this.said += lost * VOICE_FRAME * 1000
      this.next = (part.count + 1) & 0xffff
      this.decode(part.opus)
      this.said += VOICE_FRAME * 1000
    }
  }

  private decode(data: Uint8Array) {
    if (this.failures >= MOST_FAILURES) return
    if (!this.decoder || this.decoder.state === 'closed') {
      this.decoder = new AudioDecoder({ output: this.play, error: () => this.failures++ })
      this.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 })
    }
    // Far more than there ever is, unless a demo was made to have it.
    if (this.decoder.decodeQueueSize * VOICE_FRAME > MOST_AHEAD * 4000) return
    // It copies the bytes.
    this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(this.said), duration: VOICE_FRAME * 1000, data: data as Uint8Array<ArrayBuffer> }))
  }

  private readonly play = (audio: AudioData) => {
    const { context, speed } = this
    const { numberOfFrames, sampleRate, timestamp } = audio
    const now = context.currentTime
    const since = timestamp / 1e6 / speed
    // The first one, or one that came too late.
    if (this.began === null || this.began + since < now) this.began = now + BEHIND - since
    const at = this.began + since
    if (at > now + MOST_AHEAD) {
      // What comes after it takes its time.
      this.began -= numberOfFrames / sampleRate / speed
      return audio.close()
    }
    const buffer = context.createBuffer(1, numberOfFrames, sampleRate)
    audio.copyTo(buffer.getChannelData(0), { planeIndex: 0, format: 'f32-planar' })
    audio.close()
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: speed })
    source.connect(this.place)
    source.onended = () => this.playing.delete(source)
    this.playing.add(source)
    source.start(Math.round(at * RATE) / RATE)
  }

  /** In the game's space, where z goes the other way than in the picture. */
  put({ x, y, z }: LiveVector) {
    this.place.positionX.value = x
    this.place.positionY.value = y
    this.place.positionZ.value = -z
  }

  dispose() {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    for (const source of this.playing) source.stop()
    this.place.disconnect()
  }
}

/** What players say, heard from where they are. */
export class Voices {
  private context: AudioContext | null = null
  private readonly speakers = new Map<number, Speaker>()
  /** When each was last heard of, for the sign over them. Also those who are too far away to be heard. */
  private readonly talking = new Map<number, number>()
  private speed = 1
  private readonly ears: LiveVector = { x: 0, y: 0, z: 0 }
  /** A video has no sound, and its time doesn't go as fast as that of whoever makes it. */
  isMuted = false

  /** `mouthOf` is where someone is heard from, in the game's space. */
  constructor(private readonly mouthOf: (id: number) => LiveVector | null) {}

  /** How fast a demo plays. */
  setSpeed(speed: number) {
    if (speed === this.speed) return
    this.speed = speed
    this.hush()
  }

  hear(id: number, data: Uint8Array) {
    this.talking.set(id, performance.now())
    // Browsers only let a page make a sound after a click or a key.
    if (this.isMuted || !canPlayVoices() || navigator.userActivation?.hasBeenActive === false || this.speed < SPEEDS.least || this.speed > SPEEDS.most) return
    const mouth = this.mouthOf(id)
    if (!mouth) return
    const speaker = this.speakers.get(id) ?? this.add(id, this.distanceTo(mouth))
    if (!speaker) return
    speaker.heardAt = performance.now()
    readVoice(data, speaker.take)
  }

  isTalking(id: number) {
    return performance.now() - (this.talking.get(id) ?? -Infinity) < SIGN_FOR
  }

  private distanceTo({ x, y, z }: LiveVector) {
    return Math.hypot(x - this.ears.x, y - this.ears.y, z - this.ears.z)
  }

  private add(id: number, distance: number) {
    if (distance > RANGE) return null
    if (this.speakers.size >= MOST_SPEAKERS) {
      const away = (x: number) => {
        const mouth = this.mouthOf(x)
        return mouth ? this.distanceTo(mouth) : Infinity
      }
      const farthest = [...this.speakers.keys()].map((x) => ({ id: x, distance: away(x) })).reduce((a, b) => (b.distance > a.distance ? b : a))
      if (farthest.distance <= distance) return null
      this.drop(farthest.id)
    }
    this.context ??= new AudioContext({ sampleRate: RATE })
    if (this.context.state === 'suspended') void this.context.resume()
    const speaker = new Speaker(this.context, this.speed)
    this.speakers.set(id, speaker)
    const mouth = this.mouthOf(id)
    if (mouth) speaker.put(mouth)
    return speaker
  }

  private drop(id: number) {
    this.speakers.get(id)?.dispose()
    this.speakers.delete(id)
  }

  update(camera: THREE.Camera) {
    const { elements } = camera.matrixWorld
    Object.assign(this.ears, { x: elements[12], y: elements[13], z: -elements[14] })
    if (!this.talking.size) return
    const now = performance.now()
    for (const [id, at] of this.talking) if (now - at > FORGET_AFTER) this.talking.delete(id)
    if (this.context) putEars(this.context, camera)
    for (const [id, speaker] of this.speakers) {
      const mouth = this.mouthOf(id)
      if (!mouth || now - speaker.heardAt > FORGET_AFTER || this.distanceTo(mouth) > RANGE * 1.2) this.drop(id)
      else speaker.put(mouth)
    }
  }

  /** Nobody finishes what they were saying, as when a demo goes to another time. */
  hush() {
    for (const id of [...this.speakers.keys()]) this.drop(id)
    this.talking.clear()
  }

  dispose() {
    this.hush()
    void this.context?.close()
    this.context = null
  }
}
