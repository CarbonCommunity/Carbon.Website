import * as THREE from 'three'
import type { LiveVector } from '../../../server/live'
import type { AssetClient } from '../../../rust-files/client'
import type { EffectSound } from '../../../rust-files/effect'
import { SpatialSounds } from '../render/spatial-sounds'

/** From farther away than this nothing is heard, but for what is loud (m). */
const RANGE = 70
const LOUD_RANGE = 350
const LOUD = /explo|rocket|c4|satchel|mlrs|thunder|collapse/
/** Only so many begin within a stretch of time (ms), the first ones. */
const MOST = 14
const STRETCH = 400
/** A sound that had to be read first and comes later than this is left out (ms). */
const LATE = 500
const SIGNS = ['pointerdown', 'keydown'] as const

/** What things on the server sound like, from where they happen. */
export class Noises {
  private readonly sounds: SpatialSounds
  private readonly known = new Map<string, Promise<EffectSound[]>>()
  private readonly silent = new Set<string>()
  /** Browsers only let a page make a sound after a click or a key. */
  private isAwake = navigator.userActivation?.hasBeenActive ?? false
  private began: number[] = []

  constructor(private readonly client: AssetClient) {
    this.sounds = new SpatialSounds(client)
    if (!this.isAwake) for (const name of SIGNS) window.addEventListener(name, this.wake, { capture: true, passive: true })
  }

  private readonly wake = () => {
    this.isAwake = true
    this.stopWaiting()
  }

  private stopWaiting() {
    for (const name of SIGNS) window.removeEventListener(name, this.wake, { capture: true })
  }

  private of(path: string) {
    let pending = this.known.get(path)
    if (!pending) {
      pending = this.client.effect(path).then((x) => x?.sounds ?? []).catch(() => [])
      this.known.set(path, pending)
    }
    return pending
  }

  /** `at` is in the game's space. */
  async effect(path: string, at: LiveVector, camera: THREE.Camera) {
    if (!this.isAwake || this.silent.has(path)) return
    const { x, y, z } = camera.position
    if (Math.hypot(at.x - x, at.y - y, -at.z - z) > (LOUD.test(path) ? LOUD_RANGE : RANGE)) return
    const asked = performance.now()
    this.began = this.began.filter((time) => asked - time < STRETCH)
    if (this.began.length >= MOST) return
    this.began.push(asked)
    const sounds = await this.of(path)
    if (!sounds.length) return void this.silent.add(path)
    if (!this.isAwake) return
    this.sounds.wake()
    await this.sounds.prepare(sounds)
    if (this.isAwake && performance.now() - asked < LATE) this.sounds.play(sounds, new THREE.Vector3(at.x, at.y, at.z))
  }

  readonly play = (sounds: EffectSound[], at: THREE.Vector3) => {
    if (!this.isAwake) return
    this.sounds.wake()
    this.sounds.play(sounds, at)
  }

  update(camera: THREE.Camera) {
    if (this.isAwake) this.sounds.listen(camera)
  }

  dispose() {
    this.isAwake = false
    this.stopWaiting()
    this.sounds.dispose()
  }
}
