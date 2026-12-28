<script setup lang="ts">
import { ImageUp, Trash2 } from '@lucide/vue'
import { ref, useTemplateRef } from 'vue'
import { makeLogo } from '../model/brand'
import { urlOf } from '../model/pictures'
import { CORNERS, type Corner, MARK_SIZE, type Watermark } from '../model/showcase'
import RangeField from './RangeField.vue'
import { useShowcase } from './use-showcase'

/** The watermark: for all shots and scenes, or for one of them. */
const props = defineProps<{ mark: Watermark; isForAll: boolean }>()
/** Changes of the same series are one step to undo. */
const emit = defineEmits<{ change: [change: Partial<Watermark>, series?: string] }>()
const { logo, name, setLogo } = useShowcase()
const file = useTemplateRef('file')
const problem = ref('')

function pick(kind: Watermark['kind']) {
  if (kind === props.mark.kind) return
  // A logo has to be larger than letters to be made out.
  emit('change', { kind, ...(kind === 'none' ? {} : { size: kind === 'logo' ? 0.13 : 0.045 }) })
}

async function takeLogo(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0]
  input.value = ''
  if (!picked) return
  problem.value = ''
  try {
    setLogo(await makeLogo(picked))
  } catch {
    problem.value = 'This file couldn’t be read as a picture. PNG and SVG work best.'
  }
}

const textOf = (event: Event) => (event.target as HTMLInputElement).value
const isOn = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div class="fields">
    <div class="named"><span>Shows</span><div class="segments" role="group" aria-label="Watermark"><button v-for="[id, label] in ([['none', 'None'], ['text', 'Name'], ['logo', 'Logo']] as const)" :key="id" type="button" :aria-pressed="mark.kind === id" @click="pick(id)">{{ label }}</button></div></div>
    <div v-if="isForAll || mark.kind === 'logo'" class="named"><span title="There is one logo in a map, also for the outro">Logo</span>
      <div class="logo">
        <img v-if="logo" :src="urlOf(logo)" alt="Your logo" />
        <button type="button" class="button" @click="file?.click()"><ImageUp /> {{ logo ? 'Change' : 'Pick a picture' }}</button>
        <button v-if="logo" type="button" class="icon" aria-label="Remove the logo" title="Remove the logo" @click="setLogo(null)"><Trash2 :size="14" /></button>
        <input ref="file" type="file" accept="image/*" hidden @change="takeLogo" />
      </div>
    </div>
    <p v-if="problem" class="note problem" role="alert">{{ problem }}</p>
    <template v-if="mark.kind !== 'none'">
      <label v-if="mark.kind === 'text'" class="named">Name <input class="field" type="text" maxlength="200" :placeholder="name" :value="mark.text" @input="emit('change', { text: textOf($event) }, 'mark-text')" /></label>
      <label class="named">Where <select class="field" :value="mark.corner" @change="emit('change', { corner: textOf($event) as Corner })"><option v-for="x in CORNERS" :key="x" :value="x">{{ x[0].toUpperCase() + x.slice(1) }}</option></select></label>
      <RangeField :model-value="mark.size" label="Size" :min="MARK_SIZE.least" :max="MARK_SIZE.most" v-bind="MARK_SIZE.typed" :step="0.005" :scale="100" unit="%" @update:model-value="(value) => emit('change', { size: value }, 'mark-size')" />
      <RangeField :model-value="mark.opacity" label="Strength" :min="0.05" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => emit('change', { opacity: value }, 'mark-opacity')" />
      <template v-if="isForAll">
        <label class="check"><input type="checkbox" :checked="mark.onPictures" @change="emit('change', { onPictures: isOn($event) })" /> On pictures</label>
        <label class="check"><input type="checkbox" :checked="mark.onVideo" @change="emit('change', { onVideo: isOn($event) })" /> On the video</label>
      </template>
    </template>
  </div>
</template>

<style scoped>
.logo {
  display: flex;
  align-items: center;
  gap: 5px;
}

.logo img {
  max-width: 60px;
  max-height: 34px;
  object-fit: contain;
}
</style>
