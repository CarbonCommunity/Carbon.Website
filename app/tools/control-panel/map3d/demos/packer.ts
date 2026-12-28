import { DemoProblem } from './demo'
import { BROKEN, gunzip, gzip } from './gzip'
import type { PackDone, PackJob } from './pack-worker'

/** Packs and unpacks the parts of demos away from the page: browsers pack right where they are asked to, and the map would stop for that long. */
export class Packer {
  private worker: Worker | null = null
  private isAlone = typeof Worker === 'undefined'
  private readonly waiting = new Map<number, { job: PackJob; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void }>()
  private count = 0

  pack(bytes: Uint8Array) {
    return this.run({ id: this.count++, bytes })
  }

  /** Rejects when that isn't what comes out of it. */
  unpack(bytes: Uint8Array, size: number) {
    return this.run({ id: this.count++, bytes, size })
  }

  stop() {
    this.worker?.terminate()
    this.worker = null
    for (const { reject } of this.waiting.values()) reject(new Error('Stopped'))
    this.waiting.clear()
  }

  private run(job: PackJob) {
    if (!this.worker && !this.isAlone) this.start()
    const { worker } = this
    if (!worker) return here(job)
    return new Promise<Uint8Array>((resolve, reject) => {
      this.waiting.set(job.id, { job, resolve, reject })
      worker.postMessage(job)
    })
  }

  private start() {
    try {
      this.worker = new Worker(new URL('./pack-worker.ts', import.meta.url), { type: 'module', name: 'demo-pack' })
    } catch {
      this.isAlone = true
      return
    }
    this.worker.onmessage = ({ data }: MessageEvent<PackDone>) => {
      const waiting = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      if (data.bytes) waiting?.resolve(data.bytes)
      else waiting?.reject(new DemoProblem(BROKEN))
    }
    // It didn't load, as when the connection is gone. Then what it was given is done here.
    this.worker.onerror = () => {
      this.isAlone = true
      this.worker?.terminate()
      this.worker = null
      const left = [...this.waiting.values()]
      this.waiting.clear()
      for (const { job, resolve, reject } of left) here(job).then(resolve, reject)
    }
  }
}

const here = ({ bytes, size }: PackJob) => (size === undefined ? gzip(bytes) : gunzip(bytes, size))
