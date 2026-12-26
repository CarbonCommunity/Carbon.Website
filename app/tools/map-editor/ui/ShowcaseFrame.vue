<script setup lang="ts">
import { computed, inject, onUnmounted, ref, shallowRef, useTemplateRef, watch, watchEffect } from 'vue'
import { editorKey } from '../editor'
import { drawMark, drawOutro, drawVignette, loadLetters, logoImage } from '../model/brand'
import { coveredOf, markOf, PICTURE_SIZES, sizeOf, VIDEO_SIZES } from '../model/showcase'
import { useShowcase } from './use-showcase'
import type { Box } from './workspace'

/** What will be in the picture, with what is written on it. The rest of the view is darker. */
const props = defineProps<{ picture: Box; room: Box }>()
const { showcase } = inject(editorKey)!
const { data, logo, name, owner } = useShowcase()
const canvas = useTemplateRef('canvas')
const GAP = 10
/** With less room beside its middle than this, the frame goes below the panels. */
const LEAST = 150

/** What plays, or else what is worked on. */
const shown = computed(() => showcase.playing ?? owner.value)
const look = computed(() => shown.value?.look ?? data.value.look)
const mark = computed(() => markOf(data.value, shown.value, isVideo.value))

/** The look and the watermark are shown on what was worked on before them. */
watch(() => showcase.tab, (tab) => { if (tab === 'pictures' || tab === 'video') showcase.isVideo = tab === 'video' }, { immediate: true })
const isVideo = computed(() => showcase.isVideo || (showcase.tab === 'brand' && showcase.brand === 'outro'))
const size = computed(() => (isVideo.value ? sizeOf(VIDEO_SIZES, data.value.video.size) : sizeOf(PICTURE_SIZES, data.value.pictures.size)))

/** Around the middle of the map's canvas, as that is where the camera looks. */
const frame = computed(() => {
  const { picture, room } = props
  const [x, y] = [picture.x + picture.width / 2, picture.y + picture.height / 2]
  const across = Math.min(x - room.x, room.x + room.width - x) - GAP
  const down = Math.min(y - room.y, room.y + room.height - y) - GAP
  const width = (across < LEAST ? picture.width / 2 - GAP : across) * 2
  const height = (down < LEAST ? picture.height / 2 - GAP : down) * 2
  const scale = Math.max(1e-3, Math.min(width / size.value.width, height / size.value.height))
  const own = { width: Math.max(2, Math.round(size.value.width * scale)), height: Math.max(2, Math.round(size.value.height * scale)) }
  return { ...own, left: Math.round(x - own.width / 2), top: Math.round(y - own.height / 2) }
})
const covered = computed(() => (isVideo.value ? coveredOf(size.value) : null))
const part = (x: number) => `${x * 100}%`
watchEffect(() => {
  const part = Math.min(1, frame.value.height / Math.max(1, props.picture.height))
  if (part !== showcase.frame.part) showcase.frame = { part }
  if (size.value.width !== showcase.size.width || size.value.height !== showcase.size.height) showcase.size = { width: size.value.width, height: size.value.height }
})

/** Goes up when letters came in that weren't there before. */
const letters = ref(0)
watch(() => [mark.value.text, data.value.outro.title, data.value.outro.line, name.value], (texts) => loadLetters(...texts).then(() => letters.value++), { immediate: true })

watchEffect(() => {
  showcase.look = look.value
  showcase.fps = data.value.video.fps
})

const image = shallowRef<HTMLImageElement | null>(null)
let asked = 0
watch(logo, async (value) => {
  const own = ++asked
  const next = await logoImage(value)
  if (own === asked) image.value = next
}, { immediate: true })
onUnmounted(() => asked++)

watchEffect(() => {
  void letters.value
  const target = canvas.value
  if (!target) return
  const { width, height } = frame.value
  const scale = Math.min(2, devicePixelRatio)
  target.width = Math.round(width * scale)
  target.height = Math.round(height * scale)
  const context = target.getContext('2d')!
  const { outro } = data.value
  drawVignette(context, target.width, target.height, look.value.vignette)
  const isOutro = showcase.outroAt !== null || (showcase.tab === 'brand' && showcase.brand === 'outro' && outro.isOn && !showcase.isPlaying)
  if (isOutro) drawOutro(context, target.width, target.height, outro, image.value, name.value, showcase.outroAt ?? 60, 'below')
  else drawMark(context, target.width, target.height, mark.value, image.value, name.value, covered.value)
  if (showcase.dark) {
    context.fillStyle = `rgb(0 0 0 / ${showcase.dark})`
    context.fillRect(0, 0, target.width, target.height)
  }
}, { flush: 'post' })
</script>

<template>
  <div class="showcase-frame" aria-hidden="true">
    <canvas ref="canvas" :style="{ left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px` }" />
    <div v-if="covered && showcase.hasGuide && !showcase.job" class="guide" :style="{ left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px` }">
      <div :style="{ inset: `${part(covered.top)} ${part(covered.right)} ${part(covered.bottom)} ${part(covered.left)}` }" />
    </div>
    <div v-if="showcase.showsFocus && !showcase.job" class="focus" :style="{ left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px` }">
      <!-- What the lens looks at in the middle: see findFocus in lens.ts. -->
      <i v-if="look.focus === 'middle'" :style="{ width: `${frame.height * 0.34}px` }" />
      <span>Sharp at {{ showcase.sharpAt }} m</span>
    </div>
  </div>
</template>

<style scoped>
.showcase-frame {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.guide {
  position: absolute;
  overflow: hidden;
}

.guide div {
  position: absolute;
  border: 1px dashed rgb(255 255 255 / 0.8);
  box-shadow: 0 0 0 9999px rgb(10 11 8 / 0.3);
}

.focus {
  position: absolute;
  display: grid;
  place-items: center;
}

.focus i {
  aspect-ratio: 1;
  border: 1px dashed rgb(255 255 255 / 0.8);
}

.focus span {
  position: absolute;
  top: 8px;
  padding: 2px 8px;
  background: rgb(10 11 8 / 0.8);
  color: #fff;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

canvas {
  position: absolute;
  outline: 1px solid rgb(255 255 255 / 0.75);
  box-shadow: 0 0 0 9999px rgb(10 11 8 / 0.55);
}
</style>
