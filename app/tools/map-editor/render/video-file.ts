import type { StreamTargetChunk, VideoCodec } from 'mediabunny'

/** Puts the pictures of a canvas together into a video file, with what the browser has for that. `frames` is about how many there will be. */
export async function startVideo(canvas: HTMLCanvasElement, fps: number, frames: number) {
  // Only those who make a video load it.
  const { CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_VERY_HIGH, StreamTarget, WebMOutputFormat } = await import('mediabunny')
  const { width, height } = canvas
  const options = { width, height, quality: QUALITY_VERY_HIGH }
  // Every shop and player takes the first one. Not every computer can make it in all sizes.
  const inMp4: VideoCodec[] = ['avc', 'av1', 'vp9']
  let codec = 'VideoEncoder' in window ? await getFirstEncodableVideoCodec(inMp4, options) : null
  const isMp4 = !!codec
  if ('VideoEncoder' in window) codec ??= await getFirstEncodableVideoCodec(['vp8'], options)
  if (!codec) throw new Error('This browser can’t make videos in this size. Try a smaller one, or Chrome, Edge or Carbon Suite.')
  const parts = blobParts()
  // The list of frames goes to the front, so a video plays before all of it is there. Its room is kept free from the start.
  const format = isMp4 ? new Mp4OutputFormat({ fastStart: 'reserve' }) : new WebMOutputFormat()
  const output = new Output({ format, target: new StreamTarget(new WritableStream({ write: parts.write }), { chunked: true }) })
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_VERY_HIGH, keyFrameInterval: 1 })
  // More than enough: a frame without room would end the video, and room for one is a few bytes.
  output.addVideoTrack(source, { frameRate: fps, maximumPacketCount: Math.ceil(frames * 1.5) + 100 })
  await output.start()
  let frame = 0
  return {
    /** Takes what is on the canvas as the next frame. */
    add: () => source.add(frame++ / fps, 1 / fps),
    async finish() {
      await output.finalize()
      return { blob: parts.join(isMp4 ? 'video/mp4' : 'video/webm'), ending: isMp4 ? 'mp4' : 'webm' }
    },
    cancel: () => output.cancel(),
  }
}

/** A file made of many small blobs. Browsers take no more than 2 GB in one piece, and move blobs to the disk when they get many. */
export function blobParts() {
  let parts: Blob[] = []
  let size = 0
  return {
    write({ data, position }: Pick<StreamTargetChunk, 'data' | 'position'>) {
      const part = new Blob([data])
      if (position === size) parts.push(part)
      else {
        // What is known only at the end goes over what is there.
        const all = new Blob(parts)
        parts = [all.slice(0, position), part, all.slice(position + part.size)]
      }
      size = Math.max(size, position + part.size)
    },
    join: (type: string) => new Blob(parts, { type }),
  }
}
