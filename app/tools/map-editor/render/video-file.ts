import type { VideoCodec } from 'mediabunny'

/** Puts the pictures of a canvas together into a video file, with what the browser has for that. */
export async function startVideo(canvas: HTMLCanvasElement, fps: number) {
  // Only those who make a video load it.
  const { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_VERY_HIGH, WebMOutputFormat } = await import('mediabunny')
  const { width, height } = canvas
  const options = { width, height, quality: QUALITY_VERY_HIGH }
  // Every shop and player takes the first one. Not every computer can make it in all sizes.
  const inMp4: VideoCodec[] = ['avc', 'av1', 'vp9']
  let codec = 'VideoEncoder' in window ? await getFirstEncodableVideoCodec(inMp4, options) : null
  const isMp4 = !!codec
  if ('VideoEncoder' in window) codec ??= await getFirstEncodableVideoCodec(['vp8'], options)
  if (!codec) throw new Error('This browser can’t make videos in this size. Try a smaller one, or Chrome, Edge or Carbon Suite.')
  const target = new BufferTarget()
  const output = new Output({ format: isMp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target })
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_VERY_HIGH, keyFrameInterval: 1 })
  output.addVideoTrack(source, { frameRate: fps })
  await output.start()
  let frame = 0
  return {
    /** Takes what is on the canvas as the next frame. */
    add: () => source.add(frame++ / fps, 1 / fps),
    async finish() {
      await output.finalize()
      const type = isMp4 ? 'video/mp4' : 'video/webm'
      return { blob: new Blob([target.buffer!], { type }), ending: isMp4 ? 'mp4' : 'webm' }
    },
    cancel: () => output.cancel(),
  }
}
